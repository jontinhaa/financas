import { describe, expect, it } from 'vitest'

import { FakeLedgerGateway } from '../testing/fakeLedgerGateway.ts'
import { goalProgress, loadGoals, splitReserve } from './goals.ts'

const goal = { id: 'g', name: 'Viagem', targetCents: 100_000, archived: false }
const month = (id: string, m: string, amountCents: number, goalId = 'g') => ({
  id,
  goalId,
  month: m,
  amountCents,
})

describe('metas', () => {
  it('soma os meses, diz quanto falta e não arredonda para cima', () => {
    const p = goalProgress(goal, [
      month('1', '2026-10', 50_000),
      month('2', '2026-11', 49_950),
      month('3', '2026-11', 9_999, 'outra'),
    ])
    expect(p).toMatchObject({ savedCents: 99_950, missingCents: 50, percent: 99 })
    expect(p.months.map((m) => m.month)).toEqual(['2026-11', '2026-10'])
  })

  it('sem valor não há quanto falta; passou do valor, para em 100', () => {
    expect(goalProgress({ ...goal, targetCents: null }, [])).toMatchObject({
      savedCents: 0,
      missingCents: null,
      percent: null,
    })
    expect(goalProgress(goal, [month('1', '2026-10', 250_000)])).toMatchObject({
      missingCents: 0,
      percent: 100,
    })
  })

  it('só a meta que é a reserva fica junto da reserva; "Reserva da moto" é um desejo', () => {
    const all = ['Viagem', 'Reserva da moto', 'Reserva de emergência'].map((name, i) =>
      goalProgress({ ...goal, id: String(i), name }, []),
    )
    const { reserve, others } = splitReserve(all)
    expect(reserve?.goal.name).toBe('Reserva de emergência')
    expect(others.map((g) => g.goal.name)).toEqual(['Viagem', 'Reserva da moto'])
  })

  it('cria com valor, acompanha e a arquivada sai da lista', async () => {
    const gateway = new FakeLedgerGateway()
    const made = await gateway.createGoal('Reserva')
    if (!made.ok) throw new Error('não criou')
    await gateway.updateGoal(made.value.id, { targetCents: 40_000 })
    await gateway.setMonthGoal(made.value.id, '2026-12', 10_000)
    expect(await loadGoals(gateway)).toMatchObject({
      ok: true,
      value: [{ goal: { name: 'Reserva' }, percent: 25, savedCents: 10_000 }],
    })
    await gateway.updateGoal(made.value.id, { archived: true })
    expect(await loadGoals(gateway)).toEqual({ ok: true, value: [] })
  })
})
