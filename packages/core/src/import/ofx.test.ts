import { describe, expect, it } from 'vitest'

import { OFX_CREDIT_CARD, OFX_INTER_XML, OFX_ITAU_SGML } from './fixtures.ts'
import { looksLikeOfx, parseOfx, parseOfxDate } from './ofx.ts'

describe('parseOfxDate', () => {
  it('sem hora, vale a data escrita', () => {
    expect(parseOfxDate('20261104')).toBe('2026-11-04')
  })

  it('com hora e fuso de Brasília, a data local', () => {
    expect(parseOfxDate('20261103000000[-3:BRT]')).toBe('2026-11-03')
  })

  it('meia-noite em ponto vale a data escrita, mesmo com fuso GMT', () => {
    expect(parseOfxDate('20261106000000[0:GMT]')).toBe('2026-11-06')
    expect(parseOfxDate('20261106000000.000[0:GMT]')).toBe('2026-11-06')
    expect(parseOfxDate('20260230000000[0:GMT]')).toBeNull()
  })

  it('02h em GMT é 23h do dia anterior em Belém', () => {
    expect(parseOfxDate('20261106020000[0:GMT]')).toBe('2026-11-05')
  })

  it('aceita fração de segundo e fuso fracionado', () => {
    expect(parseOfxDate('20261106100000.000[-3.5:NST]')).toBe('2026-11-06')
  })

  it('com hora mas sem fuso, vale a data escrita', () => {
    expect(parseOfxDate('20261106020000')).toBe('2026-11-06')
  })

  it('data inexistente não rola para o mês seguinte', () => {
    expect(parseOfxDate('20260230120000[0:GMT]')).toBeNull()
  })

  it('recusa texto que não é data', () => {
    expect(parseOfxDate('ontem')).toBeNull()
  })
})

describe('looksLikeOfx', () => {
  it('reconhece SGML e XML, e não reconhece CSV', () => {
    expect(looksLikeOfx(OFX_ITAU_SGML)).toBe(true)
    expect(looksLikeOfx(OFX_INTER_XML)).toBe(true)
    expect(looksLikeOfx('data;valor\n')).toBe(false)
  })
})

describe('parseOfx', () => {
  it('lê o SGML do Itaú, com vírgula decimal e sem fechar as folhas', () => {
    const { kind, rows, skipped } = parseOfx(OFX_ITAU_SGML)
    expect(kind).toBe('bank')
    expect(rows).toEqual([
      { occurredOn: '2026-11-03', amountCents: -4590, description: 'PADARIA SÃO JOSÉ' },
      { occurredOn: '2026-11-03', amountCents: -500, description: 'CAFÉ DA PRAÇA' },
      { occurredOn: '2026-11-03', amountCents: -500, description: 'CAFÉ DA PRAÇA' },
      {
        occurredOn: '2026-11-05',
        amountCents: 350000,
        description: 'TED RECEBIDA EMPRESA FICTICIA LTDA',
      },
      {
        occurredOn: '2026-11-10',
        amountCents: -18932,
        description: 'PIX ENVIADO 10/11 AÇOUGUE BOI BOM',
      },
    ])
    expect(skipped).toEqual([{ line: expect.any(Number) as number, reason: 'zero_amount' }])
  })

  it('lê o XML do Inter, com entidades, NAME + MEMO e fuso GMT', () => {
    const { rows } = parseOfx(OFX_INTER_XML)
    expect(rows).toEqual([
      {
        occurredOn: '2026-11-04',
        amountCents: -3250,
        description: 'Pix enviado: "Cp :18236120-Restaurante Sabor & Arte"',
      },
      {
        occurredOn: '2026-11-05',
        amountCents: 15000,
        description: 'Pix recebido: "Cp :00000000-Cliente Exemplo"',
      },
      {
        occurredOn: '2026-11-20',
        amountCents: -8990,
        description: 'Compra no debito - Mercado Bom Preço',
      },
    ])
  })

  it('junta NAME e MEMO quando o MEMO não repete o NAME', () => {
    const { rows } = parseOfx(
      '<OFX><STMTTRN><DTPOSTED>20261101<TRNAMT>-1.00<NAME>LOJA X<MEMO>PARC 1/2</STMTTRN></OFX>',
    )
    expect(rows[0]?.description).toBe('LOJA X PARC 1/2')
  })

  it('sem descrição, usa um texto padrão', () => {
    const { rows } = parseOfx('<OFX><STMTTRN><DTPOSTED>20261101<TRNAMT>-1.00</STMTTRN></OFX>')
    expect(rows[0]?.description).toBe('Lançamento sem descrição')
  })

  it('pula linha sem data ou com valor inválido, dizendo a linha', () => {
    const { rows, skipped } = parseOfx(
      [
        '<OFX>',
        '<STMTTRN><TRNAMT>-1.00</STMTTRN>',
        '<STMTTRN><DTPOSTED>20261101<TRNAMT>x</STMTTRN>',
      ].join('\n'),
    )
    expect(rows).toEqual([])
    expect(skipped).toEqual([
      { line: 2, reason: 'invalid_date' },
      { line: 3, reason: 'invalid_amount' },
    ])
  })

  it('pula data antes de 2000', () => {
    const { skipped } = parseOfx('<OFX><STMTTRN><DTPOSTED>19991231<TRNAMT>-1.00</STMTTRN></OFX>')
    expect(skipped[0]?.reason).toBe('date_too_old')
  })

  it('aceita STMTTRN sem fechamento, cortando no fim da lista', () => {
    const { rows } = parseOfx(
      '<OFX><BANKTRANLIST><STMTTRN><DTPOSTED>20261101<TRNAMT>-1.00<MEMO>A<STMTTRN><DTPOSTED>20261102<TRNAMT>-2.00<MEMO>B</BANKTRANLIST><LEDGERBAL><BALAMT>9</LEDGERBAL></OFX>',
    )
    expect(rows.map((r) => r.amountCents)).toEqual([-100, -200])
  })

  it('reconhece fatura de cartão', () => {
    expect(parseOfx(OFX_CREDIT_CARD).kind).toBe('credit_card')
  })
})
