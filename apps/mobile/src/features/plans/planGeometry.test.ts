import { planGeometry } from './planGeometry.ts'

const trail = (free: number[], needed: number) =>
  free.map((freeCents, i) => ({
    month: `2027-0${String(i + 1)}`,
    freeCents,
    neededCents: needed,
  })) as unknown as Parameters<typeof planGeometry>[0]

const heights = (path: string) => [...path.matchAll(/[ML]\S+ ([\d.]+)/g)].map((m) => Number(m[1]))

describe('gráfico do plano', () => {
  it('as linhas ocupam o quadro, mesmo com valores altos e parecidos', () => {
    const g = planGeometry(trail([900000, 1000000, 1100000], 1000000), '2027-02', 300, 128)
    expect(g).not.toBeNull()
    const ys = heights(g?.free ?? '')
    expect(Math.max(...ys) - Math.min(...ys)).toBeGreaterThan(70)
    expect(Math.max(...ys)).toBeLessThan(128)
  })

  it('o ponto fica no mês em que as linhas se cruzam', () => {
    const g = planGeometry(trail([900000, 1000000, 1100000], 1000000), '2027-02', 300, 128)
    expect(g?.cross?.x).toBe(150)
  })
})
