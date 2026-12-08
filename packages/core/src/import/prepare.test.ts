import { describe, expect, it } from 'vitest'

import { CSV_INTER, OFX_CREDIT_CARD, OFX_INTER_XML, OFX_ITAU_SGML } from './fixtures.ts'
import { MAX_IMPORT_BYTES, MAX_IMPORT_ROWS, prepareImport } from './prepare.ts'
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

  it('CSV é sempre extrato de conta', () => {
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
