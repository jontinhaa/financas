import { describe, expect, it } from 'vitest'

import { runMonitors } from './runMonitors.ts'
import { id, input, rule, tx } from './testing.ts'

const focusRule = (maxCount: number, month = '2026-12', categoryId = id('delivery')) => ({
  id: id('foco'),
  filter: { type: 'focus', month, categoryId, maxCount },
})
const now = { date: '2026-12-22', time: '12:00' }

describe('month_focus (Pirarucu)', () => {
  it('fica quieto antes do limite', () => {
    const transactions = [tx('2026-12-02', -4000, 'delivery'), tx('2026-12-05', -4200, 'ifood')]
    expect(runMonitors(input({ now, transactions, customRules: [focusRule(3)] }))).toEqual([])
  })

  it('avisa ao chegar no limite, contando as filhas, com o total e os dias que faltam', () => {
    const transactions = [
      tx('2026-12-02', -4000, 'delivery'),
      tx('2026-12-05', -4200, 'ifood'),
      tx('2026-12-09', -4600, 'delivery'),
      tx('2026-12-10', -9900, 'mercado'),
      tx('2026-11-28', -4000, 'delivery'),
    ]
    expect(runMonitors(input({ now, transactions, customRules: [focusRule(3)] }))).toEqual([
      {
        ruleId: id('foco'),
        monitorKey: 'month_focus',
        dedupeKey: `focus:${id('foco')}:2026-12:3:at`,
        payload: {
          type: 'month_focus',
          month: '2026-12',
          categoryId: id('delivery'),
          count: 3,
          maxCount: 3,
          spentCents: 12800,
          stage: 'at',
          daysLeft: 9,
        },
      },
    ])
  })

  it('ao passar, a chave muda para "over" e não repete a cada gasto', () => {
    const base = [
      tx('2026-12-02', -4000, 'delivery'),
      tx('2026-12-05', -4000, 'delivery'),
      tx('2026-12-09', -4000, 'delivery'),
    ]
    const over = runMonitors(input({ now, transactions: base, customRules: [focusRule(2)] }))
    const further = runMonitors(
      input({
        now,
        transactions: [...base, tx('2026-12-12', -4000, 'delivery')],
        customRules: [focusRule(2)],
      }),
    )
    expect(over.map((d) => d.dedupeKey)).toEqual([`focus:${id('foco')}:2026-12:2:over`])
    expect(further.map((d) => d.dedupeKey)).toEqual([`focus:${id('foco')}:2026-12:2:over`])
  })

  it('não conta estorno, transferência nem lançamento no futuro', () => {
    const transactions = [
      tx('2026-12-02', -4000, 'delivery'),
      tx('2026-12-03', 4000, 'delivery'),
      tx('2026-12-04', -4000, 'delivery', { transferId: id('transf') }),
      tx('2026-12-28', -4000, 'delivery'),
    ]
    expect(runMonitors(input({ now, transactions, customRules: [focusRule(2)] }))).toEqual([])
  })

  it('foco de outro mês ou com filtro fora do formato não avisa e não derruba os outros', () => {
    const transactions = [tx('2026-12-02', -4000, 'delivery')]
    const broken = { id: id('quebrado'), filter: { type: 'focus', maxCount: 'muito' } }
    expect(
      runMonitors(
        input({ now, transactions, customRules: [focusRule(1, '2026-11'), broken, focusRule(1)] }),
      ).map((d) => d.dedupeKey),
    ).toEqual([`focus:${id('foco')}:2026-12:1:at`])
  })

  it('no último dia do mês, faltam zero dias', () => {
    const transactions = [tx('2026-12-31', -4000, 'delivery')]
    const [draft] = runMonitors(
      input({
        now: { date: '2026-12-31', time: '20:00' },
        transactions,
        customRules: [focusRule(1)],
      }),
    )
    expect(draft?.payload).toMatchObject({ daysLeft: 0 })
  })

  it('roda mesmo sem nenhum vigia embutido ligado', () => {
    const transactions = [tx('2026-12-02', -4000, 'delivery')]
    expect(
      runMonitors(input({ now, transactions, rules: [], customRules: [focusRule(1)] })),
    ).toHaveLength(1)
    expect(rule('trends').monitorKey).toBe('trends')
  })
})
