import { ringSlices } from './ringGeometry.ts'

describe('ringSlices', () => {
  it('fatias somam a volta inteira menos os vãos', () => {
    const slices = ringSlices([50, 30, 20], 500, 20)
    const drawn = slices.reduce((a, s) => a + s.length, 0)
    expect(drawn).toBeCloseTo(500 - 3 * 25)
    expect(slices.map((s) => s.start)).toEqual([12.5, 262.5, 412.5])
  })

  it('uma categoria só fecha a rosca', () => {
    expect(ringSlices([10], 500, 20)).toEqual([{ length: 500, start: 0 }])
  })

  it('fatia mínima vira um ponto dentro do próprio espaço', () => {
    const [, tiny] = ringSlices([999, 1], 500, 20)
    expect(tiny?.length).toBe(0.5)
    expect(tiny?.start).toBeCloseTo(499.75)
  })

  it('sem gasto não há rosca', () => {
    expect(ringSlices([], 500, 20)).toEqual([])
    expect(ringSlices([0], 500, 20)).toEqual([])
  })
})
