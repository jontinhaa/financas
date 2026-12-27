import { describe, expect, it } from 'vitest'

import { CAT, makeInput, row } from './test-input.ts'
import { weekReview, weekToReview } from './week.ts'

describe('weekToReview', () => {
  it('na segunda mostra a que acabou; no resto, a de agora', () => {
    expect(weekToReview('2026-12-21')).toEqual({ from: '2026-12-14', to: '2026-12-20' })
    expect(weekToReview('2026-12-20')).toEqual({ from: '2026-12-14', to: '2026-12-20' })
    expect(weekToReview('2026-12-23')).toEqual({ from: '2026-12-21', to: '2026-12-23' })
  })
})

describe('weekReview', () => {
  const history = [
    row('2026-11-23', -10_000),
    row('2026-12-01', -12_000),
    row('2026-12-06', -40_000), // domingo: só conta quando a semana está completa
    row('2026-12-08', -14_000),
  ]

  it('semana completa contra a mediana das anteriores', () => {
    const review = weekReview(
      makeInput('2026-12-21', [
        ...history,
        row('2026-12-15', -20_000, { categoryId: CAT.fun, description: 'SHOW' }),
        row('2026-12-18', -5_000),
        row('2026-12-21', -99_000), // já é a semana nova
      ]),
    )
    expect(review).toMatchObject({
      complete: true,
      spentCents: 25_000,
      normalCents: 14_000,
      quietDays: 5,
      biggest: { description: 'SHOW', cents: 20_000 },
      topCategory: { cents: 20_000 },
    })
  })

  it('no meio da semana compara só até o mesmo dia', () => {
    const review = weekReview(makeInput('2026-12-16', [...history, row('2026-12-15', -20_000)]))
    // Seg a qua das três semanas antes: 10.000, 12.000 e 14.000.
    expect(review).toMatchObject({ complete: false, spentCents: 20_000, normalCents: 12_000 })
  })

  it('histórico curto não inventa uma semana normal', () => {
    const review = weekReview(makeInput('2026-12-16', [row('2026-12-08', -1_000)]))
    expect(review.normalCents).toBeNull()
    expect(review.biggest).toBeNull()
  })
})
