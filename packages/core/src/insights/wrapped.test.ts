import { describe, expect, it } from 'vitest'

import { makeInput, row } from './test-input.ts'
import { wrapped } from './wrapped.ts'

const monthsOf = (input: ReturnType<typeof makeInput>) =>
  wrapped(input, { from: '2026-01-01', to: '2026-12-17' }).screens.find(
    (s) => s.id === 'retro-meses',
  )

describe('retrospectiva: o lugar onde mais gastou', () => {
  const YEAR = { from: '2026-01-01', to: '2026-12-17' }
  const visits = [
    row('2026-10-05', -2_000, { description: 'PADARIA DA ESQUINA' }),
    row('2026-10-12', -2_000, { description: 'PADARIA DA ESQUINA' }),
    row('2026-10-19', -2_000, { description: 'PADARIA DA ESQUINA' }),
    row('2026-10-20', -30_000, { description: 'MERCADO CENTRAL' }),
  ]
  const rent = [
    row('2026-10-10', -85_000, { description: 'ALUGUEL CENTRO' }),
    row('2026-11-10', -85_000, { description: 'ALUGUEL CENTRO' }),
  ]
  const recurring = [
    { seriesKey: 'aluguel centro', cadence: 'monthly', status: 'confirmed' } as const,
  ]
  const placeOf = (input: ReturnType<typeof makeInput>) => {
    const { screens } = wrapped(input, YEAR)
    const summary = screens.find((s) => s.id === 'retro-resumo')
    return {
      screen: screens.find((s) => s.id === 'retro-lugar')?.place,
      summary: summary?.topPlaceLabel,
    }
  }

  it('é o que levou mais dinheiro, e não o mais visitado; o resumo diz o mesmo', () => {
    expect(placeOf(makeInput('2026-12-17', visits))).toMatchObject({
      screen: { label: 'MERCADO CENTRAL', count: 1, totalCents: 30_000 },
      summary: 'MERCADO CENTRAL',
    })
  })

  it('o aluguel confirmado não ganha de uma compra', () => {
    const input = makeInput('2026-12-17', [...visits, ...rent], { recurring })
    expect(placeOf(input).screen?.label).toBe('MERCADO CENTRAL')
  })

  it('só com conta fixa no ano, ela aparece', () => {
    const input = makeInput('2026-12-17', rent, { recurring })
    expect(placeOf(input).screen?.label).toBe('ALUGUEL CENTRO')
  })
})

describe('retrospectiva: o mês mais leve', () => {
  it('nunca é o mês de agora nem o primeiro pela metade', () => {
    const input = makeInput('2026-12-17', [
      row('2026-08-25', -100), // começou no fim de agosto
      row('2026-09-10', -9_000),
      row('2026-10-10', -4_000),
      row('2026-11-10', -6_000),
      row('2026-12-02', -200), // dezembro ainda corre
    ])
    expect(monthsOf(input)).toMatchObject({
      heaviest: { month: '2026-09' },
      lightest: { month: '2026-10', cents: 4_000 },
    })
  })

  it('com um mês inteiro só, a tela não aparece', () => {
    const input = makeInput('2026-12-17', [row('2026-11-02', -9_000), row('2026-12-02', -200)])
    expect(monthsOf(input)).toBeUndefined()
  })
})
