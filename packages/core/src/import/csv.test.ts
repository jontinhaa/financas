import { describe, expect, it } from 'vitest'

import { parseCsv, parseCsvDate, splitCsvLine } from './csv.ts'
import { CSV_INTER, CSV_ITAU, CSV_ITAU_HEADERLESS } from './fixtures.ts'

describe('splitCsvLine', () => {
  it('respeita aspas, separador dentro delas e aspas dobradas', () => {
    expect(splitCsvLine('a;"b;c";"d ""e""";', ';')).toEqual(['a', 'b;c', 'd "e"', ''])
  })

  it('tira espaços das pontas', () => {
    expect(splitCsvLine(' a , b ', ',')).toEqual(['a', 'b'])
  })
})

describe('parseCsvDate', () => {
  it.each([
    ['05/11/2026', '2026-11-05'],
    ['5/1/26', '2026-01-05'],
    ['2026-11-05', '2026-11-05'],
  ])('%s → %s', (text, iso) => {
    expect(parseCsvDate(text)).toBe(iso)
  })

  it('recusa o que não é data', () => {
    expect(parseCsvDate('05-11-2026')).toBeNull()
  })
})

describe('parseCsv', () => {
  it('lê o Inter: pula o título e junta histórico e descrição', () => {
    const csv = parseCsv(CSV_INTER)
    expect(csv?.format).toBe('csv_inter')
    expect(csv?.rows).toEqual([
      {
        occurredOn: '2026-11-04',
        amountCents: -3250,
        description: 'Pix enviado Restaurante Sabor e Arte',
      },
      { occurredOn: '2026-11-06', amountCents: 15000, description: 'Pix recebido Cliente Exemplo' },
      {
        occurredOn: '2026-11-20',
        amountCents: -8990,
        description: 'Compra no debito Mercado Bom Preço',
      },
      {
        occurredOn: '2026-11-21',
        amountCents: -123456,
        description: 'Pagamento efetuado Conta de luz',
      },
    ])
    expect(csv?.skipped).toEqual([])
  })

  it('lê o Itaú: pula saldo, aceita aspas e aponta data quebrada', () => {
    const csv = parseCsv(CSV_ITAU)
    expect(csv?.format).toBe('csv_itau')
    expect(csv?.rows).toEqual([
      { occurredOn: '2026-11-03', amountCents: -4590, description: 'PADARIA SAO JOSE' },
      { occurredOn: '2026-11-03', amountCents: -500, description: 'CAFE DA PRACA' },
      { occurredOn: '2026-11-03', amountCents: -500, description: 'CAFE DA PRACA' },
      {
        occurredOn: '2026-11-05',
        amountCents: 350000,
        description: 'TED 341.0001 EMPRESA FICTICIA; LTDA',
      },
    ])
    expect(csv?.skipped).toEqual([
      { line: 2, reason: 'balance_line' },
      { line: 6, reason: 'balance_line' },
      { line: 8, reason: 'invalid_date' },
    ])
  })

  it('lê o Itaú sem cabeçalho', () => {
    const csv = parseCsv(CSV_ITAU_HEADERLESS)
    expect(csv?.format).toBe('csv_itau')
    expect(csv?.rows.map((r) => r.amountCents)).toEqual([-4590, 350000])
  })

  it('lê um CSV genérico com vírgula como separador', () => {
    const csv = parseCsv('Data,Descrição,Valor\n2026-11-01,Mercado,"-10,50"\n')
    expect(csv?.format).toBe('csv')
    expect(csv?.rows).toEqual([
      { occurredOn: '2026-11-01', amountCents: -1050, description: 'Mercado' },
    ])
  })

  it('linha sem valor é pulada como valor inválido', () => {
    const csv = parseCsv('data;descrição;valor\n01/11/2026;Algo;\n')
    expect(csv?.skipped).toEqual([{ line: 2, reason: 'invalid_amount' }])
  })

  it('não reconhece um texto qualquer', () => {
    expect(parseCsv('nome;idade\nAna;30\n')).toBeNull()
    expect(parseCsv('')).toBeNull()
  })
})
