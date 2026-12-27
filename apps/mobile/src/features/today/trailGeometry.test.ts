import type { TrailDay } from '@financas/core'

import { trailGeometry } from './trailGeometry.ts'

const trail = (...cents: number[]): TrailDay[] =>
  cents.map((c, i) => ({ on: `2026-12-${String(i + 1).padStart(2, '0')}`, cents: c, items: [] }))

describe('linha do saldo', () => {
  it('anda em degraus e fica dentro do desenho', () => {
    const g = trailGeometry(trail(1000, 1000, 400, 900), 116, 100, 8)
    expect(g.points).toHaveLength(4)
    expect(g.line).toMatch(/^M8\.0 14\.0H\d+\.\dH\d+\.\dV\d+\.\dH\d+\.\dV\d+\.\d$/)
    for (const p of g.points) {
      expect(p.y >= 0 && p.y <= 100).toBe(true)
    }
  })

  it('mostra o zero só quando o saldo chega perto ou passa dele', () => {
    expect(trailGeometry(trail(1000, 900), 100, 100, 8).zeroY).toBeNull()
    const g = trailGeometry(trail(1000, -200), 100, 100, 8)
    expect(g.zeroY).not.toBeNull()
    expect(g.points[1]?.y).toBeGreaterThan(g.zeroY ?? 0)
  })

  it('saldo parado não divide por zero', () => {
    for (const p of trailGeometry(trail(0, 0), 100, 100, 8).points) {
      expect(Number.isFinite(p.y)).toBe(true)
    }
  })
})
