import { describe, expect, it } from 'vitest'

import type { UpcomingItem } from '../dashboard/upcoming.ts'
import { freeChoices, freeMoney, TRAIL_DAYS } from './freeMoney.ts'

const TODAY = '2026-12-24'
const item = (on: string, amountCents: number, label = 'x'): UpcomingItem => ({
  key: `${label}:${on}`,
  source: 'series',
  on,
  label,
  amountCents,
  estimated: true,
})
const base = { today: TODAY, cashCents: 100000, guardedCents: 0 }

describe('freeMoney', () => {
  it('divide o que sobra das contas pelos dias até a próxima entrada', () => {
    const free = freeMoney({
      ...base,
      items: [item('2026-12-28', -40000, 'Luz'), item('2027-01-05', 300000, 'Salário')],
    })
    expect(free).toMatchObject({
      freeCents: 60000,
      until: '2027-01-04',
      days: 12,
      perDayCents: 5000,
      shortOn: null,
      lowest: { on: '2026-12-28', cents: 60000 },
    })
    expect(free.nextIncome?.label).toBe('Salário')
    expect(free.trail).toHaveLength(TRAIL_DAYS + 1)
  })

  it('tira o que está separado para planos', () => {
    const free = freeMoney({ ...base, guardedCents: 30000, items: [] })
    expect(free.freeCents).toBe(70000)
  })

  it('sem entrada à vista, faz durar até o fim do mês', () => {
    expect(freeMoney({ ...base, items: [] })).toMatchObject({
      nextIncome: null,
      until: '2026-12-31',
      days: 8,
      perDayCents: 12500,
    })
  })

  it('avisa o dia em que falta e não oferece gasto', () => {
    const free = freeMoney({
      ...base,
      items: [
        item('2026-12-30', -130000, 'Fatura'),
        item('2027-01-02', -5000),
        item('2027-01-05', 300000),
      ],
    })
    expect(free).toMatchObject({ shortOn: '2026-12-30', freeCents: -35000, perDayCents: 0 })
    expect(free.lowest).toEqual({ on: '2027-01-02', cents: -35000 })
  })

  it('conta depois do salário também segura dinheiro, se o salário não der conta', () => {
    const free = freeMoney({
      ...base,
      items: [item('2027-01-05', 50000), item('2027-01-10', -120000)],
    })
    expect(free.freeCents).toBe(30000)
  })

  it('soma o que sai e o que entra no mesmo dia', () => {
    const free = freeMoney({
      ...base,
      items: [item('2027-01-05', 300000), item('2027-01-05', -20000)],
    })
    expect(free.trail.find((d) => d.on === '2027-01-05')?.cents).toBe(380000)
  })

  it('Pix pequeno marcado não vira "próximo salário"', () => {
    const free = freeMoney({
      ...base,
      items: [item('2026-12-26', 2000, 'Pix'), item('2027-01-05', 300000, 'Salário')],
    })
    expect(free.nextIncome?.label).toBe('Salário')
  })
})

describe('freeChoices', () => {
  const item = (on: string, amountCents: number, source: UpcomingItem['source']) => ({
    key: on,
    label: on,
    on,
    amountCents,
    source,
    estimated: false,
  })
  const money = (cashCents: number, billOn: string) =>
    freeMoney({
      today: '2026-12-25',
      cashCents,
      guardedCents: 0,
      items: [item('2027-01-05', 320000, 'series'), item(billOn, -100000, 'statement')],
    })

  it('fatura logo depois da entrada: guardando e deixando, sobre os mesmos dias', () => {
    // 11 dias, de 25 de dezembro a 4 de janeiro.
    expect(freeChoices(money(210000, '2027-01-05'))).toEqual([
      { kind: 'keeping', freeCents: 110000, perDayCents: 10000 },
      { kind: 'leaving', freeCents: 210000, perDayCents: 19090 },
    ])
  })

  it('fatura antes da entrada já está descontada: um valor só', () => {
    expect(freeChoices(money(210000, '2027-01-02'))).toEqual([
      { kind: 'plain', freeCents: 110000, perDayCents: 10000 },
    ])
  })

  it('gastar hoje desce os dois; o que falta para guardar aparece negativo', () => {
    expect(freeChoices(money(210000, '2027-01-05'), 121000)).toEqual([
      { kind: 'keeping', freeCents: -11000, perDayCents: 0 },
      { kind: 'leaving', freeCents: 89000, perDayCents: 8090 },
    ])
  })
})
