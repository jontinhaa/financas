import { describe, expect, it } from 'vitest'

import { monthOutlook, projectedPace } from './outlook.ts'
import type { PacePoint } from './pace.ts'

const point = (
  day: number,
  currentCents: number | null,
  averageCents: number | null,
  knownCents = currentCents ?? 0,
  more: { rhythmCents?: number; openCents?: number } = {},
) =>
  ({
    day,
    currentCents,
    averageCents,
    knownCents,
    rhythmCents: more.rhythmCents ?? averageCents,
    openCents: more.openCents ?? 0,
  }) satisfies PacePoint

describe('monthOutlook', () => {
  it('compara com o mesmo dia e projeta com o resto da média', () => {
    const pace = [point(1, 1000, 2000), point(2, 5000, 6000), point(3, null, 9000, 5000)]
    expect(monthOutlook(pace)).toEqual({
      day: 2,
      spentCents: 5000,
      diffCents: -1000,
      projectedCents: 8000,
      rest: { scheduledCents: 0, openCents: 0, rhythmCents: 3000 },
      averageCents: 9000,
    })
    expect(projectedPace(pace)).toEqual([
      { day: 2, cents: 5000 },
      { day: 3, cents: 8000 },
    ])
  })

  it('sem histórico não inventa previsão', () => {
    const pace = [point(1, 1000, null), point(2, null, null)]
    expect(monthOutlook(pace)).toMatchObject({
      spentCents: 1000,
      diffCents: null,
      projectedCents: null,
    })
    expect(projectedPace(pace)).toEqual([])
  })

  it('soma o marcado, as contas em aberto e o ritmo do que varia (ADR 0055)', () => {
    // A média do mês inteiro é 9000, mas 2000 dela são contas conhecidas.
    const pace = [
      point(1, 5000, 6000, 5000, { rhythmCents: 4000 }),
      point(2, null, 8000, 5000, { rhythmCents: 5000, openCents: 700 }),
      point(3, null, 9000, 9000, { rhythmCents: 5000, openCents: 2700 }),
    ]
    const outlook = monthOutlook(pace)
    expect(outlook.rest).toEqual({ scheduledCents: 4000, openCents: 2700, rhythmCents: 1000 })
    expect(outlook.projectedCents).toBe(12700)
    expect(projectedPace(pace).map((p) => p.cents)).toEqual([5000, 6700, 12700])
  })

  it('nunca fica abaixo do gasto mais o que já se sabe que sai', () => {
    // Ritmo zerado: os outros meses não gastaram nada daqui até o fim.
    const pace = [point(1, 5000, 6000), point(2, null, 6000, 5000, { openCents: 3740 })]
    expect(monthOutlook(pace).projectedCents).toBe(8740)
  })

  it('nunca fecha abaixo do que já saiu', () => {
    // Um estorno no fim dos outros meses não devolve o gasto deste.
    const pace = [point(1, 5000, 6000), point(2, null, 4000, 5000)]
    expect(monthOutlook(pace).projectedCents).toBe(5000)
  })

  it('mês que ainda não começou deve fechar na média', () => {
    const pace = [point(1, null, 2000), point(2, null, 6000)]
    expect(monthOutlook(pace)).toMatchObject({ day: 0, spentCents: 0, projectedCents: 6000 })
    expect(projectedPace(pace)).toEqual([])
  })

  it('mês fechado fecha no que gastou', () => {
    const pace = [point(1, 1000, 2000), point(2, 7000, 6000)]
    expect(monthOutlook(pace)).toMatchObject({ projectedCents: 7000, diffCents: 1000 })
  })
})
