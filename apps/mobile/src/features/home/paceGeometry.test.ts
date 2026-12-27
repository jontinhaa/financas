import { isPast, lockAfterMs } from '../lock/idle.ts'
import { deviceCanBlur } from '../../ui/glassMode.tsx'
import { paceGeometry, SIDE } from './paceGeometry.ts'
import { paceSentence } from './texts.ts'

describe('linha do mês', () => {
  it('fica dentro da área e só passa pelos dias que já foram', () => {
    const none = { rhythmCents: 0, openCents: 0 }
    const pace = [
      { day: 1, currentCents: 0, averageCents: 1000, knownCents: 0, ...none },
      { day: 2, currentCents: 5000, averageCents: 2000, knownCents: 5000, ...none },
      { day: 3, currentCents: null, averageCents: 3000, knownCents: 5000, ...none },
    ]
    const g = paceGeometry(pace, [{ day: 3, cents: 7500 }], 300, 100)
    expect(g.points).toHaveLength(2)
    for (const point of g.points) {
      expect(point.x).toBeGreaterThan(-1)
      expect(point.x).toBeLessThan(301)
      expect(point.y).toBeGreaterThan(-1)
      expect(point.y).toBeLessThan(101)
    }
    expect(g.step).toBeCloseTo((300 - SIDE * 2) / 2)
  })

  it('frase da comparação', () => {
    expect(paceSentence(null, null)).toMatch(/mês inteiro/)
    expect(paceSentence(0, null)).toBe('Igual à sua média até aqui.')
    expect(paceSentence(-1234, 5)).toMatch(/^R\$\s12,34 abaixo da sua média no dia 5\.$/)
  })
})

describe('regras do aparelho', () => {
  it('bloqueia depois do tempo e quando o relógio anda para trás', () => {
    expect(isPast(1000, 1000 + lockAfterMs('2') - 1, lockAfterMs('2'))).toBe(false)
    expect(isPast(1000, 1000 + lockAfterMs('2'), lockAfterMs('2'))).toBe(true)
    expect(isPast(5000, 1000, lockAfterMs('2'))).toBe(true)
  })

  it('desfoque só do Android 12 em diante', () => {
    expect(deviceCanBlur('android', 30)).toBe(false)
    expect(deviceCanBlur('android', 31)).toBe(true)
    expect(deviceCanBlur('ios', '18.0')).toBe(true)
  })
})
