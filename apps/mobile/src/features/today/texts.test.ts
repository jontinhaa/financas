import { freeMoney, type UpcomingItem } from '@financas/core'

import { freeDetail, stepText } from './texts.ts'

const TODAY = '2026-12-24'
const free = (cashCents: number, amountCents = 0) =>
  freeMoney({
    today: TODAY,
    cashCents,
    guardedCents: 0,
    items:
      amountCents === 0
        ? []
        : [
            {
              key: 'x',
              source: 'series',
              on: '2026-12-30',
              label: 'Luz',
              amountCents,
              estimated: true,
            },
          ],
  })

describe('textos do dia', () => {
  it('diz o que já foi descontado', () => {
    expect(freeDetail(free(80000), TODAY)).toBe('Já descontadas as contas que vêm aí.')
  })

  it('quando falta, diz o dia', () => {
    expect(freeDetail(free(1000, -5000), TODAY)).toBe('O saldo fica negativo em 30 de dez.')
  })

  it('a fatura que vence com o salário é dita, com o que falta para guardar', () => {
    const item = (
      label: string,
      on: string,
      amountCents: number,
      source: UpcomingItem['source'],
    ) => ({
      key: label,
      label,
      on,
      amountCents,
      source,
      estimated: false,
    })
    const money = (cents: number, billOn: string) =>
      freeMoney({
        today: TODAY,
        cashCents: cents,
        guardedCents: 0,
        items: [
          item('Salário', '2027-01-05', 320000, 'series'),
          item('Cartão Norte', billOn, -117823, 'statement'),
        ],
      })
    expect(freeDetail(money(240000, '2027-01-05'), TODAY).replace(/\u00a0/g, ' ')).toBe(
      'A fatura de R$ 1.178,23 vence em 5 de jan.',
    )
    expect(freeDetail(money(100000, '2027-01-05'), TODAY).replace(/\u00a0/g, ' ')).toBe(
      'A fatura de R$ 1.178,23 vence em 5 de jan. Para guardar tudo, faltam R$ 178,23.',
    )
    // Antes do salário, ela já saiu do dinheiro livre: não há o que avisar.
    expect(freeDetail(money(240000, '2027-01-03'), TODAY)).toBe(
      'Já descontadas as contas que vêm aí.',
    )
  })

  it('cada próximo passo tem frase; tudo certo não ocupa a tela', () => {
    expect(stepText({ code: 'all_good' }, TODAY)).toBeNull()
    expect(stepText({ code: 'review', count: 1 }, TODAY)?.title).toBe('1 lançamento para conferir')
    expect(stepText({ code: 'short', on: '2026-12-25', missingCents: 1000 }, TODAY)?.detail).toBe(
      'Pelo que está previsto, o saldo fica negativo amanhã.',
    )
  })
})
