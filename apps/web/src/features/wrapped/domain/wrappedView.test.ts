import { describe, expect, it } from 'vitest'

import { imageFilename, summaryImage, wrappedTitle } from './wrappedView.ts'

const period = { from: '2026-01-01', to: '2026-12-17' }

describe('textos da retrospectiva', () => {
  it('o título segue o período escolhido', () => {
    expect(wrappedTitle({ preset: 'year' }, period)).toBe('Retrospectiva 2026')
    expect(wrappedTitle({ preset: 'month' }, { from: '2026-12-01', to: '2026-12-17' })).toBe(
      'Retrospectiva de dezembro',
    )
    expect(wrappedTitle({ preset: 'all' }, period)).toBe('Retrospectiva desde o começo')
  })

  it('a imagem do resumo deixa de fora o que não tem', () => {
    const image = summaryImage(
      {
        id: 'retro-resumo',
        totalCents: 123456,
        heaviestMonth: '2026-03',
        topWeekday: 6,
        topPlaceLabel: null,
        biggestPurchaseCents: null,
      },
      'Retrospectiva 2026',
      period,
    )
    expect(image.totalText).toMatch(/1\.234,56/)
    expect(image.rows.map((r) => r.label)).toEqual(['Mês mais pesado', 'Dia de mais gasto'])
    expect(image.rows[0]?.value).toBe('Março')
    expect(image.rows[1]?.value).toBe('Sábado')
  })

  it('o nome do arquivo só leva as datas', () => {
    expect(imageFilename(period)).toBe('fin4n-retrospectiva-2026-01-01-a-2026-12-17.png')
  })
})
