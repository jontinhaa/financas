import { describe, expect, it } from 'vitest'

import { alertPayloadSchema } from './payload.ts'
import { toMonitorInput } from './snapshot.ts'
import { id } from './testing.ts'

const now = { date: '2026-12-10', time: '12:00' }

const snapshot = {
  firstActivity: '2026-08-01',
  categories: [{ id: id('mercado'), kind: 'expense', parentId: null }],
  transactions: [
    {
      id: id('t1'),
      accountId: id('conta'),
      categoryId: id('mercado'),
      amountCents: -1234,
      occurredOn: '2026-12-01',
      transferId: null,
      installmentGroupId: null,
      description: 'Feira',
    },
  ],
  budgets: [{ categoryId: id('mercado'), month: '2026-10', plannedCents: 50000 }],
  reimbursements: [],
  rules: [{ id: id('r1'), monitorKey: 'trends', dayOfMonth: null, localTime: '09:00:00' }],
}

describe('toMonitorInput', () => {
  it('aceita o retrato do banco e junta a hora da rodada', () => {
    expect(toMonitorInput(snapshot, now)).toEqual({
      now,
      ...snapshot,
      wishes: [],
      cardAccountIds: [],
      recurringSeries: [],
      customRules: [],
    })
  })

  it('aceita os desejos da geladeira, sem o nome (ADR 0026)', () => {
    const wishes = [{ id: id('w1'), amountCents: 30000, remindOn: '2026-12-10' }]
    expect(toMonitorInput({ ...snapshot, wishes }, now).wishes).toEqual(wishes)
    expect(() =>
      toMonitorInput({ ...snapshot, wishes: [{ ...wishes[0], title: 'fone' }] }, now),
    ).toThrow()
  })

  it('aceita o grupo de parcelas da fatura do Inter, que vem de md5 e não tem versão RFC', () => {
    // md5('')::uuid no Postgres: versão "b" e variante "e", que z.uuid() recusa.
    const md5Group = 'd41d8cd9-8f00-b204-e980-0998ecf8427e'
    const parcela = { ...snapshot.transactions[0], installmentGroupId: md5Group }
    const input = toMonitorInput({ ...snapshot, transactions: [parcela] }, now)
    expect(input.transactions[0]?.installmentGroupId).toBe(md5Group)
    expect(() =>
      toMonitorInput(
        { ...snapshot, transactions: [{ ...parcela, installmentGroupId: 'não é id' }] },
        now,
      ),
    ).toThrow()
  })

  it('recusa campo a mais (o nome de quem deve nunca entra), centavo quebrado e vigia desconhecido', () => {
    const withDebtor = {
      ...snapshot,
      reimbursements: [
        {
          expenseTransactionId: id('t1'),
          amountCents: 100,
          settledTransactionId: null,
          debtorName: 'Fulano',
        },
      ],
    }
    expect(() => toMonitorInput(withDebtor, now)).toThrow()
    const float = { ...snapshot, budgets: [{ ...snapshot.budgets[0], plannedCents: 10.5 }] }
    expect(() => toMonitorInput(float, now)).toThrow()
    const unknown = { ...snapshot, rules: [{ ...snapshot.rules[0], monitorKey: 'horoscopo' }] }
    expect(() => toMonitorInput(unknown, now)).toThrow()
  })
})

describe('alertPayloadSchema', () => {
  it('recusa tipo desconhecido e lista grande demais', () => {
    expect(alertPayloadSchema.safeParse({ type: 'outro' }).success).toBe(false)
    const item = { categoryId: id('mercado'), currentCents: 2, averageCents: 1 }
    const big = { type: 'trends', month: '2026-12', untilDay: 15, items: [item, item, item, item] }
    expect(alertPayloadSchema.safeParse(big).success).toBe(false)
  })
})
