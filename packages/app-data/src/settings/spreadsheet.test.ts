import { describe, expect, it } from 'vitest'

import { transactionsCsv } from './spreadsheet.ts'

const row = (over: object) => ({
  id: 't1',
  account_id: 'a',
  category_id: null,
  amount_cents: -1234567,
  occurred_on: '2026-12-01',
  description: 'Padaria',
  transfer_id: null,
  ...over,
})
const data = (transactions: unknown[]) => ({
  accounts: [{ id: 'a', name: 'Banco; Teste' }],
  categories: [
    { id: 'casa', name: 'Casa', parent_id: null },
    { id: 'luz', name: 'Luz', parent_id: 'casa' },
  ],
  tags: [{ id: 'g', name: 'Viagem' }],
  transaction_tags: [{ transaction_id: 't1', tag_id: 'g' }],
  transactions,
})
const lines = (text: string | null) => (text ?? '').slice(1).trimEnd().split('\r\n')

describe('transactionsCsv', () => {
  it('sai como o Excel em português abre: marca de acento, ponto e vírgula e vírgula', () => {
    const csv = transactionsCsv(data([row({ category_id: 'luz' })]))
    expect(csv?.charCodeAt(0)).toBe(0xfeff)
    expect(lines(csv)).toEqual([
      'Data;Descrição;Valor;Tipo;Conta;Categoria;Subcategoria;Tags',
      '01/12/2026;Padaria;-12345,67;Gasto;"Banco; Teste";Casa;Luz;Viagem',
    ])
  })

  it('transferência e entrada têm o tipo certo', () => {
    const csv = lines(
      transactionsCsv(
        data([row({ id: 'x', amount_cents: 5 }), row({ id: 'y', transfer_id: 'par' })]),
      ),
    )
    expect(csv[1]).toContain(';0,05;Entrada;')
    expect(csv[2]).toContain(';Transferência;')
  })

  it('descrição que parece fórmula vai como texto, e aspas não quebram a linha', () => {
    const csv = lines(
      transactionsCsv(
        data([row({ description: '=HYPERLINK("x")' }), row({ description: ' +55 9' })]),
      ),
    )
    expect(csv[1]).toContain(`;"'=HYPERLINK(""x"")";`)
    expect(csv[2]).toContain(";' +55 9;")
  })

  it('formato estranho não vira planilha pela metade', () => {
    expect(transactionsCsv({ format_version: 1 })).toBeNull()
    expect(transactionsCsv(null)).toBeNull()
    expect(transactionsCsv(data([row({ amount_cents: 1.5 })]))).toBeNull()
  })
})
