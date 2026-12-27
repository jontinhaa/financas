import { describe, expect, it } from 'vitest'

import { fail, ok } from '../ledger/domain/errors.ts'
import { countToReview, leftoverText, leftoverTitle, toLeftovers, unreadText } from './leftovers.ts'

const line = {
  msg: 'm1',
  order: 2,
  description: 'LOJA DE TENIS',
  cents: -8990,
  occurredOn: '2026-12-05',
  reason: 'parece com um que você já lançou',
  installmentNumber: 1,
  installmentCount: 3,
  twin: { id: 't1', description: 'Tênis', occurredOn: '2026-12-04', cents: -8990 },
}

describe('linhas da fatura para decidir', () => {
  it('lê a resposta do banco e descarta o que não reconhece', () => {
    const { lines, unread } = toLeftovers({
      lines: [line, 7, null],
      unread: [{ msg: 'm1', due: '05/01/2027', missingCents: 5320 }],
    })
    expect(lines).toMatchObject([
      { amountCents: -8990, installment: { number: 1, count: 3 }, twin: { id: 't1' } },
    ])
    expect(unread).toEqual([{ msg: 'm1', due: '05/01/2027', missingCents: 5320 }])
    expect(toLeftovers('x')).toEqual({ lines: [], unread: [] })
  })

  it('explica cada caso', () => {
    const [read] = toLeftovers({ lines: [line] }).lines
    if (read === undefined) throw new Error('sem linha')
    expect(leftoverTitle(read)).toBe('LOJA DE TENIS (parcela 1 de 3)')
    expect(leftoverText(read)).toContain('“Tênis”')
    expect(leftoverText({ ...read, twin: null, reason: 'linha sem data' })).toBe(
      'Veio sem data na fatura.',
    )
    expect(leftoverText({ ...read, twin: null, reason: 'outra' })).toContain('não soube')
    expect(unreadText({ msg: 'm', due: '05/01/2027', missingCents: 5320 })).toContain('53,20')
  })

  it('conta junto com os importados, e a falha das linhas não esconde os importados', async () => {
    const pending = { countPendingReview: () => Promise.resolve(ok(3)) }
    const left = toLeftovers({ lines: [line], unread: [{ msg: 'm', due: null, missingCents: 1 }] })
    expect(
      await countToReview({ ...pending, getInvoiceLeftovers: () => Promise.resolve(ok(left)) }),
    ).toEqual(ok(5))
    expect(
      await countToReview({
        ...pending,
        getInvoiceLeftovers: () => Promise.resolve(fail('network')),
      }),
    ).toEqual(ok(3))
  })
})
