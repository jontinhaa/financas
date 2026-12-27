import { describe, expect, it } from 'vitest'

import { CSV_INTER, OFX_CREDIT_CARD, OFX_INTER_XML, OFX_ITAU_SGML } from './fixtures.ts'
import { MAX_IMPORT_BYTES, MAX_IMPORT_ROWS, fitImport, prepareImport } from './prepare.ts'
import { latin1Bytes, nodePlatform, utf8Bytes } from './testPlatform.ts'

describe('prepareImport', () => {
  it('OFX do Itaú em 1252: acentos certos, período e totais', () => {
    const result = prepareImport(latin1Bytes(OFX_ITAU_SGML), nodePlatform)
    if (!result.ok) throw new Error(result.error)
    const { format, rows, skipped, period, totals } = result.value
    expect(format).toBe('ofx')
    expect(rows[0]?.description).toBe('PADARIA SÃO JOSÉ')
    expect(rows).toHaveLength(5)
    expect(skipped).toHaveLength(1)
    expect(period).toEqual({ first: '2026-11-03', last: '2026-11-10' })
    expect(totals).toEqual({ incomeCents: 350000, expenseCents: 24522, netCents: 325478 })
  })

  it('OFX do Inter em UTF-8', () => {
    const result = prepareImport(utf8Bytes(OFX_INTER_XML), nodePlatform)
    expect(result.ok && result.value.rows[2]?.description).toBe(
      'Compra no debito - Mercado Bom Preço',
    )
  })

  it('CSV do Inter com BOM', () => {
    const bom = String.fromCharCode(0xfeff)
    const result = prepareImport(utf8Bytes(`${bom}${CSV_INTER}`), nodePlatform)
    expect(result.ok && result.value.format).toBe('csv_inter')
  })

  it('CSV em 1252 sem declaração', () => {
    const result = prepareImport(
      latin1Bytes('data;descrição;valor\n01/11/2026;Açaí;-12,00\n'),
      nodePlatform,
    )
    expect(result.ok && result.value.rows[0]?.description).toBe('Açaí')
  })

  it.each([
    ['arquivo vazio', new Uint8Array(), 'empty_file'],
    ['só espaços', utf8Bytes('  \n '), 'empty_file'],
    ['formato desconhecido', utf8Bytes('nome;idade\nAna;30'), 'unknown_format'],
    ['sem lançamentos', utf8Bytes('data;descrição;valor\n'), 'no_transactions'],
    ['acima de 5 MB', new Uint8Array(MAX_IMPORT_BYTES + 1), 'file_too_large'],
  ])('%s', (_, bytes, error) => {
    expect(prepareImport(bytes, nodePlatform)).toEqual({ ok: false, error })
  })

  it('fatura de cartão em OFX entra, marcada como fatura', () => {
    const result = prepareImport(utf8Bytes(OFX_CREDIT_CARD), nodePlatform)
    expect(result.ok && result.value.statementKind).toBe('credit_card')
    expect(result.ok && result.value.rows.length).toBeGreaterThan(0)
  })

  it('CSV sem coluna de cartão é extrato de conta', () => {
    const result = prepareImport(
      utf8Bytes('data;descrição;valor\n01/11/2026;Mercado;-12,00\n'),
      nodePlatform,
    )
    expect(result.ok && result.value.statementKind).toBe('bank')
  })

  it('acima do teto de linhas', () => {
    const lines = Array.from(
      { length: MAX_IMPORT_ROWS + 1 },
      (_, i) => `01/11/2026;Item ${String(i)};-1,00`,
    )
    const result = prepareImport(
      utf8Bytes(['data;descrição;valor', ...lines].join('\n')),
      nodePlatform,
    )
    expect(result).toEqual({ ok: false, error: 'too_many_rows' })
  })
})

describe('fatura de cartão em CSV (falha FF)', () => {
  const read = (text: string) => {
    const result = prepareImport(utf8Bytes(text), nodePlatform)
    if (!result.ok) throw new Error(result.error)
    return result.value
  }
  const cents = (p: { rows: readonly { amountCents: number }[] }) =>
    p.rows.map((r) => r.amountCents)

  it('fatura do Nubank: compra positiva vira gasto, pagamento vira entrada', () => {
    const file = read(
      'date,title,amount\n2026-11-03,Mercado Sol,32.50\n2026-11-04,Loja - Parcela 1/3,1200.00\n2026-11-10,Pagamento recebido,-900.00\n',
    )
    expect(file).toMatchObject({ statementKind: 'credit_card', format: 'csv' })
    expect(cents(file)).toEqual([-3250, -120_000, 90_000])
    expect(file.totals).toMatchObject({ incomeCents: 90_000, expenseCents: 123_250 })
    expect(fitImport(file, false)).toEqual({ ok: false, needs: 'credit_card' })
    expect(fitImport(file, true)).toMatchObject({ ok: true, onlyIncome: false })
  })

  it('Nubank com poucas linhas: a compra é gasto, seja qual for a maioria (falha V3)', () => {
    const file = read(
      'date,title,amount\n2026-11-03,Mercado,50.00\n2026-11-10,Pagamento recebido,-300.00\n2026-11-11,Loja,-20.00\n',
    )
    expect(cents(file)).toEqual([-5000, 30_000, 2000])
    expect(fitImport(file, true)).toMatchObject({ ok: true, ask: null, prepared: file })
  })

  it('outro banco: o pagamento diz o sentido; sem pista, a pessoa responde', () => {
    const paid = read(
      'data;estabelecimento;valor\n03/11/2026;Mercado;50,00\n10/11/2026;PAGAMENTO RECEBIDO;-300,00\n11/11/2026;Estorno loja;-20,00\n',
    )
    const known = fitImport(paid, true)
    if (!known.ok) throw new Error('recusou')
    expect(known.ask).toBeNull()
    expect(cents(known.prepared)).toEqual([-5000, 30_000, 2000])

    const mixed = read(
      'data;estabelecimento;valor\n03/11/2026;Mercado;50,00\n10/11/2026;Xis;-30,00\n',
    )
    const asked = fitImport(mixed, true)
    if (!asked.ok || asked.ask === null) throw new Error('não perguntou')
    expect(asked.ask.description).toBe('Mercado')
    const answer = (isPurchase: boolean) => {
      const fit = fitImport(mixed, true, isPurchase)
      return fit.ok ? cents(fit.prepared) : []
    }
    expect(answer(true)).toEqual([-5000, 3000])
    expect(answer(false)).toEqual([5000, -3000])
  })

  it('crédito e débito separados num cartão: a coluna já diz, ninguém inverte', () => {
    const file = read(
      'Data;Estabelecimento;Crédito;Débito\n03/11/2026;Loja;20,00;\n04/11/2026;Loja;30,00;\n05/11/2026;Mercado;;50,00\n',
    )
    const fit = fitImport(file, true)
    expect(fit.ok && fit.ask === null && cents(fit.prepared)).toEqual([2000, 3000, -5000])
  })

  it('conta do Nubank: ponto decimal e sinal do arquivo', () => {
    const file = read(
      'Data,Valor,Identificador,Descrição\n03/11/2026,-32.50,a1,Pix enviado\n04/11/2026,1500.00,a2,Pix recebido\n',
    )
    expect(file.statementKind).toBe('bank')
    expect(cents(file)).toEqual([-3250, 150_000])
  })

  it('coluna em dólar não é o valor, e a que já vem negativa fica como está', () => {
    const file = read(
      'Data de compra;Final do cartão;Descrição;Parcela;Valor (em US$);Valor (em R$)\n03/11/2026;0000;Curso;Única;10,00;55,00\n04/11/2026;0000;Padaria;Única;0;8,90\n',
    )
    expect(cents(file)).toEqual([-5500, -890])
    const signed = read('data;estabelecimento;valor\n03/11/2026;Padaria;-8,90\n')
    expect(signed.statementKind).toBe('credit_card')
    expect(cents(signed)).toEqual([-890])
  })

  it('crédito e débito em colunas separadas, com ou sem sinal', () => {
    const file = read(
      'Data;Histórico;Crédito (R$);Débito (R$);Saldo (R$)\n03/11/2026;Pix recebido;1.500,00;;1.500,00\n04/11/2026;Mercado;;32,50;1.467,50\n05/11/2026;Tarifa;;-5,00;1.462,50\n06/11/2026;Estranho;x;1,00;0\n',
    )
    expect(file.statementKind).toBe('bank')
    expect(cents(file)).toEqual([150_000, -3250, -500])
    expect(file.skipped).toEqual([{ line: 5, reason: 'invalid_amount' }])
  })

  it('sem dizer o que é, segue a conta escolhida', () => {
    const file = read(
      'data;descrição;valor\n03/11/2026;Mercado;32,50\n04/11/2026;Farmácia;10,00\n05/11/2026;Padaria;8,90\n',
    )
    const card = fitImport(file, true)
    if (!card.ok) throw new Error('recusou')
    expect(cents(card.prepared)).toEqual([-3250, -1000, -890])
    expect(card.prepared.totals).toMatchObject({ incomeCents: 0, expenseCents: 5140 })
    // Numa conta comum pode ser só dinheiro recebido: entra, mas com aviso.
    expect(fitImport(file, false)).toMatchObject({ ok: true, onlyIncome: true, prepared: file })
  })

  it('o extrato do banco continua fora do cartão', () => {
    const file = read(
      'Data Lançamento;Histórico;Descrição;Valor;Saldo\n03/11/2026;Pix enviado;Ana;-10,00;0\n',
    )
    expect(file.format).toBe('csv_inter')
    expect(fitImport(file, true)).toEqual({ ok: false, needs: 'bank' })
  })
})
