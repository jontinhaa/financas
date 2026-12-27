import { describe, expect, it } from 'vitest'

import { FakeLedgerGateway } from '../testing/fakeLedgerGateway.ts'
import {
  draftDescription,
  draftIssue,
  draftOf,
  saveEditedEntry,
  saveNewEntry,
  type EntryDraft,
} from './entryDraft.ts'

function setup() {
  const gateway = new FakeLedgerGateway()
  const bank = gateway.addAccount({ name: 'Banco' })
  const card = gateway.addAccount({
    name: 'Cartão',
    kind: 'credit_card',
    card: { closingDay: 28, dueDay: 5, limitCents: null },
  })
  const draft: EntryDraft = {
    kind: 'expense',
    cents: 3250,
    description: 'Almoço',
    occurredOn: '2026-12-24',
    accountId: bank.id,
    toAccountId: null,
    categoryId: null,
    installments: 1,
    tagIds: [],
  }
  const save = (over: Partial<EntryDraft>, key = crypto.randomUUID()) =>
    saveNewEntry(gateway, {
      draft: { ...draft, ...over },
      description: 'Almoço',
      key,
      accounts: gateway.accounts,
    })
  return { gateway, bank, card, draft, save }
}

describe('rascunho de lançamento', () => {
  it('diz o que falta, e nada quando está pronto', () => {
    const { draft, gateway, bank } = setup()
    const issue = (over: Partial<EntryDraft>) =>
      draftIssue({ ...draft, ...over }, gateway.accounts)?.field ?? null
    expect(issue({})).toBeNull()
    expect(issue({ cents: 0 })).toBe('cents')
    expect(issue({ accountId: 'x' })).toBe('account')
    expect(issue({ kind: 'transfer' })).toBe('toAccount')
    expect(issue({ kind: 'transfer', toAccountId: bank.id })).toBe('toAccount')
    expect(issue({ cents: 2, installments: 3 })).toBe('installments')
  })

  it('sem descrição, usa a categoria ou o tipo', () => {
    const { draft } = setup()
    expect(draftDescription({ ...draft, description: '  ' }, 'Mercado')).toBe('Mercado')
    expect(draftDescription({ ...draft, description: '' }, null)).toBe('Gasto')
    expect(draftDescription({ ...draft, description: ' Pão ' }, 'Mercado')).toBe('Pão')
  })

  it('grava gasto e receita com o sinal certo; a mesma chave não duplica', async () => {
    const { gateway, save } = setup()
    const key = crypto.randomUUID()
    expect((await save({}, key)).ok).toBe(true)
    expect((await save({}, key)).ok).toBe(true)
    await save({ kind: 'income' })
    expect(gateway.transactions.map((t) => t.amountCents).sort((a, b) => a - b)).toEqual([
      -3250, 3250,
    ])
  })

  it('transferência move o dinheiro e não vira gasto', async () => {
    const { gateway, save, card } = setup()
    expect((await save({ kind: 'transfer', toAccountId: card.id })).ok).toBe(true)
    expect(gateway.transactions).toHaveLength(2)
    expect(new Set(gateway.transactions.map((t) => t.transferId)).size).toBe(1)
  })

  it('parcelado divide pelas faturas e a soma fecha', async () => {
    const { gateway, save, card } = setup()
    expect((await save({ accountId: card.id, installments: 3, cents: 10000 })).ok).toBe(true)
    expect(gateway.transactions.map((t) => t.amountCents)).toEqual([-3334, -3333, -3333])
  })

  it('parcelado fora do cartão é recusado', async () => {
    const { save } = setup()
    expect(await save({ installments: 3 })).toMatchObject({ ok: false })
  })

  it('editar muda o lançamento, não cria outro', async () => {
    const { gateway, save } = setup()
    await save({})
    const [before] = gateway.transactions
    if (before === undefined) throw new Error('não gravou')
    const saved = await saveEditedEntry(
      gateway,
      before,
      { ...draftOf(before), cents: 4000 },
      'Janta',
    )
    expect(saved.ok).toBe(true)
    expect(gateway.transactions).toHaveLength(1)
    expect(gateway.transactions[0]).toMatchObject({ amountCents: -4000, description: 'Janta' })
  })
})
