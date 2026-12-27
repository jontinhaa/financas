import { describe, expect, it } from 'vitest'

import { FakeLedgerGateway } from '../../testing/fakeLedgerGateway.ts'
import { askPlans } from './askPlans.ts'

const TODAY = '2026-12-20'

/** O id é escolhido aqui, para o teste poder citá-lo. */
async function addWish(gateway: FakeLedgerGateway, id: string, title: string, amountCents: number) {
  await gateway.createWish({ title, amountCents, installmentCount: null, accountId: null })
  const made = gateway.wishes.at(-1)
  if (made === undefined) throw new Error('desejo recusado')
  made.id = id
}

async function world() {
  const gateway = new FakeLedgerGateway()
  const account = gateway.addAccount({ name: 'Conta Norte', openingBalanceCents: 900_000 })
  const card = gateway.addAccount({ kind: 'credit_card', name: 'Cartão Sul' })
  gateway.addTransaction({
    accountId: account.id,
    amountCents: 500_000,
    occurredOn: '2026-11-05',
    description: 'Salário',
  })
  await addWish(gateway, 'note', 'Notebook', 350_000)
  const ask = (text: string, current: string | null = null) =>
    askPlans(gateway, text, {
      accounts: gateway.accounts,
      categories: gateway.categories,
      today: TODAY,
      current,
    })
  return { gateway, card, ask }
}

describe('askPlans', () => {
  it('"quero um carro" abre a montagem do plano com a frase inteira', async () => {
    const { ask } = await world()
    const reply = await ask('quero um carro de 40 mil')
    expect(reply?.links).toEqual([
      { to: 'new_plan', label: 'Montar o plano', phrase: 'quero um carro de 40 mil' },
    ])
  })

  it('pergunta sobre um plano responde e leva a ele', async () => {
    const { ask } = await world()
    const reply = await ask('quando dá pra comprar o notebook?')
    expect(reply?.planId).toBe('note')
    expect(reply?.text).toMatch(/Notebook/)
    expect(reply?.links).toEqual([{ to: 'plan', planId: 'note', label: 'Abrir Notebook' }])
  })

  it('só a continuação declarada herda o plano da conversa', async () => {
    const { ask } = await world()
    expect((await ask('e se eu guardar 500 por mês?', 'note'))?.planId).toBe('note')
    expect(await ask('quando cai o salário?', 'note')).toBeNull()
  })

  it('compra de agora leva valor, parcelas e cartão para a conta', async () => {
    const { ask, card } = await world()
    const reply = await ask('cabe um celular de 2400 em 10x no cartão sul?')
    expect(reply?.links).toEqual([
      {
        to: 'buy',
        label: 'Ver se cabe',
        item: 'celular',
        cents: 240_000,
        installments: 10,
        accountId: card.id,
      },
    ])
  })

  it.each([
    'almoço 32',
    'mercado 85,40 no pix',
    'quanto gastei esse mês?',
    'recebi 200 do João',
    'quanto posso gastar por dia?',
    'celular 2400',
    'o que vem aí?',
  ])('não se mete em "%s"', async (text) => {
    const { ask } = await world()
    expect(await ask(text)).toBeNull()
  })
})
