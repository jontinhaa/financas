/** Compras do banco com a conta de teste: aviso em dobro, banco trocado e lote que para no meio. */
import { fail } from '@financas/app-data/ledger/domain/errors.ts'
import { FakeAuthGateway } from '@financas/app-data/testing/fakeAuthGateway.ts'
import { FakeLedgerGateway } from '@financas/app-data/testing/fakeLedgerGateway.ts'
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native'
import { router } from 'expo-router'

import { noticeEntry } from './features/notices/noticeEntry.ts'
import { backToInbox, closeInbox, readRaw } from './features/notices/inbox.ts'
import { renderApp } from './test/renderApp.tsx'

const mockAuth = new FakeAuthGateway()
const mockLedger = new FakeLedgerGateway()

jest.mock('expo-local-authentication', () => ({
  SecurityLevel: { NONE: 0, SECRET: 1, BIOMETRIC_WEAK: 2, BIOMETRIC_STRONG: 3 },
  getEnrolledLevelAsync: () => Promise.resolve(0),
  authenticateAsync: () => Promise.resolve({ success: true }),
}))
jest.mock('./lib/env.ts', () => ({
  env: {
    supabase: { url: 'x', key: 'y' },
    webUrl: null,
    telegramBot: null,
    demo: false,
    version: '0.1.0',
    build: 0,
  },
}))
jest.mock('./lib/supabase.ts', () => ({ createSupabase: () => ({}) }))
jest.mock('@financas/app-data/auth/data/supabaseAuthGateway.ts', () => ({
  createSupabaseAuthGateway: () => mockAuth,
}))
jest.mock('@financas/app-data/ledger/data/supabaseLedgerGateway.ts', () => ({
  createSupabaseLedgerGateway: () => mockLedger,
}))
jest.mock('./lib/deviceStorage.ts')

const NUBANK = 'com.nu.production'
const WALLET = 'com.google.android.apps.walletnfcrel'
const card = mockLedger.addAccount({
  name: 'Nubank',
  kind: 'credit_card',
  card: { closingDay: 3, dueDay: 10, limitCents: null },
})
const food = mockLedger.category('Mercado').id
for (const description of ['Loja Sol', 'Loja Lua', 'Loja Mar'])
  mockLedger.addTransaction({
    accountId: card.id,
    categoryId: food,
    amountCents: -900,
    occurredOn: '2026-01-10',
    description,
  })

const bought = (id: string, who: string, money: string, app = NUBANK) => ({
  id,
  app,
  ...(app === WALLET
    ? { title: who, text: `R$ ${money} com Mastercard •••• 1234` }
    : { title: 'Compra no crédito aprovada', text: `Compra de R$ ${money} APROVADA em ${who}.` }),
  at: Date.now(),
})
const button = (name: string | RegExp) => screen.findByRole('button', { name })
const press = async (name: string | RegExp) => {
  await fireEvent.press(await button(name))
}
const count = (cents: number) =>
  mockLedger.transactions.filter((t) => t.amountCents === -cents).length

async function open(...raw: ReturnType<typeof bought>[]) {
  mockAuth.addUser({ email: 'ana@exemplo.test' })
  mockAuth.current = { email: 'ana@exemplo.test', level: 'aal2' }
  await renderApp()
  await screen.findByRole('tab', { name: 'Início' })
  await act(() => {
    closeInbox()
    for (const item of readRaw(raw)) backToInbox(item)
    router.push('/compras-do-banco')
  })
}

describe('a mesma compra avisada pelo banco e pela carteira (falha Y1)', () => {
  it('fica fora do lote e pergunta; "É a mesma" grava uma só', async () => {
    await open(
      bought('1', 'LOJA SOL', '47,31'),
      bought('2', 'LOJA SOL', '47,31', WALLET),
      bought('3', 'LOJA LUA', '12,00'),
    )
    expect(await screen.findByText('Parece a mesma compra do aviso de Nubank.')).toBeOnTheScreen()
    await press('Lançar as 2 completas')
    // A do banco entrou; a da carteira continua perguntando, e agora diz por quê.
    expect(await screen.findByText('Parece a mesma compra que você já lançou.')).toBeOnTheScreen()
    await press(/^É a mesma compra/)
    expect(await screen.findByText('Nada para lançar')).toBeOnTheScreen()
    expect(count(4731)).toBe(1)
    expect(count(1200)).toBe(1)
  })

  it('"São duas" libera a segunda, e não pergunta de novo', async () => {
    await open(bought('1', 'LOJA SOL', '58,20'), bought('2', 'LOJA SOL', '58,20', WALLET))
    await press(/^São duas compras/)
    await press('Lançar as 2')
    expect(await screen.findByText('Nada para lançar')).toBeOnTheScreen()
    expect(count(5820)).toBe(2)
  })
})

it('lote que para no meio diz quantas entraram e deixa desfazer essas (falha Y5)', async () => {
  await open(
    bought('1', 'LOJA SOL', '31,01'),
    bought('2', 'LOJA LUA', '31,02'),
    bought('3', 'LOJA MAR', '31,03'),
  )
  const create = mockLedger.createTransaction
  mockLedger.createTransaction = (input, key) =>
    input.amountCents === -3102 ? Promise.resolve(fail('invalid_input')) : create(input, key)
  await press('Lançar as 3')
  expect(await screen.findByText(/^1 de 3 lançadas\./)).toBeOnTheScreen()
  expect(count(3101)).toBe(1)
  await press('Desfazer')
  await waitFor(() => {
    expect(count(3101)).toBe(0)
  })
  mockLedger.createTransaction = create
  expect(await button('Lançar as 3')).toBeOnTheScreen()
})

it('aviso de um banco não sugere a conta de outro (falha Y3)', () => {
  const account = (name: string, credit = false) => ({
    ...card,
    id: name,
    name,
    kind: credit ? ('credit_card' as const) : ('checking' as const),
    card: credit ? card.card : null,
  })
  const [row] = mockLedger.transactions
  if (row === undefined) throw new Error('sem lançamento')
  const suggested = (app: string, text: string, name: string, credit = false) => {
    const [item] = readRaw([{ id: 'x', app, title: 'Compra aprovada', text, at: Date.now() }])
    if (item === undefined) throw new Error('não leu')
    const { draft } = noticeEntry(
      item,
      {},
      {
        rows: [{ ...row, accountId: name }],
        rules: [],
        accounts: [account(name, credit), account('Carteira'), account('Outro cartão', true)],
        categories: mockLedger.categories,
      },
    )
    return draft.accountId
  }
  const debit = 'Compra no débito de R$ 5,00 APROVADA em LOJA SOL.'
  const credit = 'Compra no crédito de R$ 5,00 APROVADA em LOJA SOL.'
  expect(suggested(NUBANK, debit, 'Inter')).toBe('')
  expect(suggested(NUBANK, credit, 'Inter ouro', true) === 'Inter ouro').toBe(false)
  // Conta com apelido pode ser dele, e na carteira cabe cartão de qualquer banco.
  expect(suggested(NUBANK, debit, 'Conta do dia')).toBe('Conta do dia')
  expect(suggested(WALLET, 'R$ 5,00 com Mastercard •••• 1234', 'Inter ouro', true)).toBe('')
})
