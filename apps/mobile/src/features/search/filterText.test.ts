import { periodText } from './filterText.ts'

describe('o período ao lado do total', () => {
  const today = '2026-12-25'

  it('sem filtro de data, diz desde quando', () => {
    expect(periodText({ from: null, to: null }, '2026-01-03', today)).toBe(
      ', desde janeiro de 2026',
    )
    expect(periodText({ from: null, to: null }, undefined, today)).toBe('')
  })

  it('com datas, diz as duas; o ano só quando é outro', () => {
    expect(periodText({ from: '2026-12-01', to: '2026-12-31' }, undefined, today)).toBe(
      ', de 1 de dez a 31 de dez',
    )
    expect(periodText({ from: '2025-11-30', to: null }, undefined, today)).toBe(
      ', de 30 de nov de 2025 a 25 de dez',
    )
  })
})
