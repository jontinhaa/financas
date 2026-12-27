import { describe, expect, it } from 'vitest'

import { committedRowIds, type CommittedRow, type MonthCommitments } from './commitments.ts'

const row = (id: string, occurredOn: string, cents: number, more: Partial<CommittedRow> = {}) => ({
  id,
  occurredOn,
  amountCents: -cents,
  transferId: null,
  description: 'POSTO CENTRAL',
  ...more,
})

const known = (cents: number, paidIds: string[] = []): MonthCommitments => ({
  month: '2026-12',
  open: [],
  known: [{ seriesKey: 'posto central', cents }],
  paidIds: new Set(paidIds),
})

describe('committedRowIds', () => {
  it('uma por mês de cada conta, a de valor mais perto: a compra avulsa fica no ritmo', () => {
    const rows = [
      row('avulsa', '2026-11-03', 2_000),
      row('conta', '2026-11-10', 9_800),
      row('outubro', '2026-10-10', 10_100),
    ]
    expect([...committedRowIds(rows, known(10_000))].sort()).toEqual(['conta', 'outubro'])
  })

  it('o que a pessoa ligou a uma conta sai do ritmo, com qualquer nome', () => {
    const rows = [row('pix', '2026-11-05', 85_000, { description: 'PIX FULANO' })]
    expect(committedRowIds(rows, known(10_000, ['pix'])).has('pix')).toBe(true)
  })

  it('parcela da segunda em diante sai; a primeira é compra do mês', () => {
    const part = (id: string, installmentNumber: number | null) =>
      row(id, '2026-11-05', 3_000, {
        description: 'LOJA',
        installmentGroupId: 'g',
        installmentNumber,
      })
    const ids = committedRowIds([part('p1', 1), part('p2', 2), part('p?', null)], known(1))
    expect([...ids].sort()).toEqual(['p2', 'p?'])
  })

  it('entrada e transferência nunca são conta', () => {
    const rows = [
      row('entrada', '2026-11-05', -10_000),
      row('guardado', '2026-11-05', 10_000, { transferId: 't' }),
    ]
    expect(committedRowIds(rows, known(10_000)).size).toBe(0)
  })
})
