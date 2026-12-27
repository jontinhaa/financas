import { describe, expect, it } from 'vitest'

import { freeMoney } from './freeMoney.ts'
import { nextStep, type NextStepInput } from './nextStep.ts'

const TODAY = '2026-12-24'
const calm: NextStepInput = {
  today: TODAY,
  refusedEntries: 0,
  overdue: [],
  free: freeMoney({ today: TODAY, cashCents: 100000, guardedCents: 0, items: [] }),
  pendingReview: 0,
  monthToClose: null,
  readyPlan: null,
  setAside: null,
}
const bill = (on: string, source: 'series' | 'scheduled' = 'series') => ({
  key: 'luz',
  source,
  on,
  label: 'Luz',
  amountCents: -20000,
  estimated: true,
})

describe('nextStep', () => {
  it('sem nada a fazer, diz que está tudo certo', () => {
    expect(nextStep(calm)).toEqual({ code: 'all_good' })
  })

  it('fatura vencida vem antes de tudo que é dinheiro, a mais antiga primeiro', () => {
    const card = { name: 'Cartão', cents: 5000 }
    expect(
      nextStep({
        ...calm,
        pendingReview: 3,
        overdue: [
          { ...card, accountId: 'b', dueOn: '2026-12-20' },
          { ...card, accountId: 'a', dueOn: '2026-12-10' },
        ],
      }),
    ).toMatchObject({ code: 'overdue_card', accountId: 'a' })
  })

  it('avisa que vai faltar, com quanto', () => {
    const free = freeMoney({
      today: TODAY,
      cashCents: 10000,
      guardedCents: 0,
      items: [bill('2027-01-03')],
    })
    expect(nextStep({ ...calm, free })).toEqual({
      code: 'short',
      on: '2027-01-03',
      missingCents: 10000,
    })
  })

  it('conta de amanhã pede atenção; a já lançada e a da semana que vem, não', () => {
    const withBill = (on: string, source?: 'scheduled') =>
      nextStep({
        ...calm,
        free: freeMoney({
          today: TODAY,
          cashCents: 100000,
          guardedCents: 0,
          items: [bill(on, source)],
        }),
      }).code
    expect(withBill('2026-12-25')).toBe('due_soon')
    expect(withBill('2026-12-25', 'scheduled')).toBe('all_good')
    expect(withBill('2027-01-02')).toBe('all_good')
  })

  it('segue a ordem: revisar, fechar o mês, comprar, separar', () => {
    const all: NextStepInput = {
      ...calm,
      pendingReview: 2,
      monthToClose: '2026-11',
      readyPlan: { id: 'p', title: 'Fone' },
      setAside: { id: 'q', title: 'Carro', cents: 5000 },
    }
    expect(nextStep(all).code).toBe('review')
    expect(nextStep({ ...all, pendingReview: 0 }).code).toBe('close_month')
    expect(nextStep({ ...all, pendingReview: 0, monthToClose: null }).code).toBe('plan_ready')
    expect(nextStep({ ...all, pendingReview: 0, monthToClose: null, readyPlan: null })).toEqual({
      code: 'set_aside',
      planId: 'q',
      title: 'Carro',
      cents: 5000,
    })
  })
})
