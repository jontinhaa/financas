import { describe, expect, it } from 'vitest'

import { FakeLedgerGateway } from '../testing/fakeLedgerGateway.ts'
import { loadToday } from './loadToday.ts'

const TODAY = '2026-12-24'

function setup() {
  const gateway = new FakeLedgerGateway()
  const bank = gateway.addAccount({ name: 'Banco', openingBalanceCents: 100000 })
  const add = (occurredOn: string, amountCents: number, description: string, accountId = bank.id) =>
    gateway.addTransaction({ accountId, amountCents, occurredOn, description })
  const load = () => loadToday(gateway, { accounts: gateway.accounts, today: TODAY })
  return { gateway, bank, add, load }
}

describe('loadToday', () => {
  it('acha o salário que volta e o aluguel, e divide o que sobra', async () => {
    const { add, load } = setup()
    for (const month of ['2026-10', '2026-11', '2026-12']) {
      add(`${month}-05`, 300000, 'Salário Empresa')
      add(`${month}-10`, -300000, 'Aluguel Casa')
    }
    const result = await load()
    if (!result.ok) throw new Error(result.error)
    expect(result.value.cashCents).toBe(100000)
    expect(result.value.free).toMatchObject({
      until: '2027-01-04',
      days: 12,
      freeCents: 100000,
      perDayCents: 8333,
    })
    expect(result.value.step.code).toBe('all_good')
  })

  it('poupança é reserva e fica fora do livre por dia', async () => {
    const { gateway, load } = setup()
    gateway.addAccount({ name: 'Reserva', kind: 'savings', openingBalanceCents: 900000 })
    const result = await load()
    if (!result.ok) throw new Error(result.error)
    expect(result.value).toMatchObject({ cashCents: 100000, savedCents: 900000 })
    expect(result.value.free?.freeCents).toBe(100000)
  })

  it('só com poupança, a conta é feita com ela', async () => {
    const gateway = new FakeLedgerGateway()
    gateway.addAccount({ name: 'Reserva', kind: 'savings', openingBalanceCents: 900000 })
    const result = await loadToday(gateway, { accounts: gateway.accounts, today: TODAY })
    expect(result).toMatchObject({ ok: true, value: { cashCents: 900000, savedCents: 0 } })
  })

  it('fatura vencida é o próximo passo', async () => {
    const { gateway, add, load } = setup()
    const card = gateway.addAccount({
      name: 'Cartão',
      kind: 'credit_card',
      card: { closingDay: 28, dueDay: 5, limitCents: null },
    })
    add('2026-11-10', -5000, 'Loja', card.id)
    const result = await load()
    expect(result).toMatchObject({
      ok: true,
      value: { step: { code: 'overdue_card', accountId: card.id, cents: 5000 } },
    })
  })

  it('só com cartão, não inventa dinheiro livre', async () => {
    const gateway = new FakeLedgerGateway()
    const result = await loadToday(gateway, { accounts: [], today: TODAY })
    expect(result).toMatchObject({ ok: true, value: { free: null, step: { code: 'all_good' } } })
  })
})
