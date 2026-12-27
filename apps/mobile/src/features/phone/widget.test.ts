import { freeMoney, type UpcomingItem } from '@financas/core'

import { widgetText } from './widget.ts'

jest.mock('../../lib/deviceStorage.ts', () => ({
  prefs: { get: () => null, set: () => undefined },
}))
jest.mock('../session/SessionRoot.tsx', () => ({ useSessionMode: () => ({ isDemo: true }) }))

const item = (on: string, amountCents: number, source: UpcomingItem['source']): UpcomingItem => ({
  key: `${source}:${on}`,
  on,
  label: source,
  amountCents,
  source,
  estimated: false,
})

const text = (items: UpcomingItem[]) => {
  const free = freeMoney({ today: '2026-12-10', cashCents: 100050, guardedCents: 0, items })
  const { title, value } = widgetText(free)
  return { title, value: value.replace(/\s/g, ' ') }
}

const salary = item('2026-12-20', 500000, 'series')

describe('widget do livre por dia', () => {
  it('sem fatura logo depois da entrada, um valor só, com centavos', () => {
    expect(text([salary])).toEqual({ title: 'Livre por dia', value: 'R$ 100,05' })
  })

  it('com a fatura logo depois, os dois, em reais inteiros e nunca para cima', () => {
    expect(text([salary, item('2026-12-22', -40000, 'statement')])).toEqual({
      title: 'Por dia, guardando a fatura ou não',
      value: 'R$ 60 ou R$ 100',
    })
  })
})
