/** Acertos do QA (ADR 0051): fatura para decidir, metas, folha preenchida e sair com fila. */
import { FakeAuthGateway } from '@financas/app-data/testing/fakeAuthGateway.ts'
import { FakeLedgerGateway } from '@financas/app-data/testing/fakeLedgerGateway.ts'
import { toLocalDate } from '@financas/core'
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native'
import { router, type Href } from 'expo-router'

import { renderApp } from './test/renderApp.tsx'

const mockAuth = new FakeAuthGateway()
const mockLedger = new FakeLedgerGateway()
const mockLock = { level: 0, success: false }

jest.mock('expo-local-authentication', () => ({
  SecurityLevel: { NONE: 0, SECRET: 1, BIOMETRIC_WEAK: 2, BIOMETRIC_STRONG: 3 },
  getEnrolledLevelAsync: () => Promise.resolve(mockLock.level),
  authenticateAsync: () => Promise.resolve({ success: mockLock.success }),
}))
jest.mock('./lib/env.ts', () => ({
  env: { supabase: { url: 'x', key: 'y' }, webUrl: null, demo: false, version: '0.1.0', build: 0 },
}))
jest.mock('./lib/supabase.ts', () => ({ createSupabase: () => ({}) }))
jest.mock('@financas/app-data/auth/data/supabaseAuthGateway.ts', () => ({
  createSupabaseAuthGateway: () => mockAuth,
}))
jest.mock('@financas/app-data/ledger/data/supabaseLedgerGateway.ts', () => ({
  createSupabaseLedgerGateway: () => mockLedger,
}))
jest.mock('./lib/deviceStorage.ts')
const today = toLocalDate(new Date())
const card = mockLedger.addAccount({
  name: 'Cartão Sol',
  kind: 'credit_card',
  card: { closingDay: 28, dueDay: 5, limitCents: null },
})
mockLedger.addAccount({ name: 'Banco Sol' })

async function open(href: Href) {
  await renderApp()
  await screen.findByRole('tab', { name: 'Início' })
  await act(() => {
    router.push(href)
  })
}
const press = async (name: string | RegExp) => {
  await fireEvent.press(await screen.findByRole('button', { name }))
}

describe('acertos do QA', () => {
  beforeEach(() => {
    mockAuth.addUser({ email: 'ana@exemplo.test' })
    mockAuth.current = { email: 'ana@exemplo.test', level: 'aal2' }
    mockLock.level = 0
    mockLock.success = false
  })

  it('a linha parecida da fatura pergunta: "é a mesma" fica uma só', async () => {
    const shoes = mockLedger.addTransaction({
      accountId: card.id,
      amountCents: -8990,
      occurredOn: today,
      description: 'Tênis',
    })
    const line = {
      msg: 'm',
      description: 'LOJA DE TENIS',
      amountCents: -8990,
      occurredOn: today,
      reason: 'parece com um que você já lançou',
      installment: null,
    }
    mockLedger.leftovers = {
      lines: [
        { ...line, order: 1, twin: { ...shoes, id: shoes.id } },
        { ...line, order: 2, description: 'ACORDO', reason: 'linha sem data', twin: null },
      ],
      unread: [{ msg: 'm', due: '05/01/2027', missingCents: 5320 }],
    }
    await open('/revisar')
    expect(await screen.findByText(/Parece “Tênis”/)).toBeOnTheScreen()
    await press('É a mesma: LOJA DE TENIS')
    expect(await screen.findByText('Ficou um lançamento só.')).toBeOnTheScreen()
    await waitFor(() => {
      expect(screen.queryByText('LOJA DE TENIS')).toBeNull()
    })
    expect(mockLedger.transactions).toHaveLength(1)
    await press('Deixar de fora: ACORDO')
    await press('Já conferi')
    expect(await screen.findByText('Tudo conferido')).toBeOnTheScreen()
  })

  it('meta: cria com valor, acompanha, e a folha preenchida pergunta antes de fechar', async () => {
    await open('/planos')
    await press(/^Nova meta/)
    const name = await screen.findByLabelText('Nome da meta')
    await fireEvent.changeText(name, 'Viagem')
    await fireEvent.press(await screen.findByLabelText('Fechar'))
    expect(await screen.findByText(/Fechar sem salvar/)).toBeOnTheScreen()
    await press('Continuar aqui')
    expect(screen.getByDisplayValue('Viagem')).toBeOnTheScreen()
    await fireEvent.changeText(screen.getByLabelText(/^Quanto quer juntar/), '100000')
    await press('Salvar')
    expect(await screen.findByText('R$ 0,00 de R$ 1.000,00')).toBeOnTheScreen()
  })

  it('sair com coisa por enviar avisa antes, até na tela de bloqueio', async () => {
    mockLedger.createTransaction = () => Promise.resolve({ ok: false, error: 'network' })
    await open('/lancar')
    await fireEvent.changeText(await screen.findByLabelText('Descrição'), 'Ônibus')
    for (const key of ['5', '0', '0']) await press(key)
    await press('Lançar')
    await screen.findByText(/^Ônibus, R\$ 5,00/)
    await screen.unmount()

    mockLock.level = 3
    await renderApp()
    await screen.findByText('O Fin4n está bloqueado.')
    await press('Sair da conta')
    expect(await screen.findByText(/^Uma mudança feita aqui ainda não subiu/)).toBeOnTheScreen()
    expect(mockAuth.current).not.toBeNull()
    await press('Sair e perder')
    expect(await screen.findByLabelText('E-mail')).toBeOnTheScreen()
  })

  it('cobrança de outro nome não paga a conta: o app pergunta, e dá para voltar atrás', async () => {
    const bank = mockLedger.accounts.find((a) => a.name === 'Banco Sol')
    mockLedger.addTransaction({
      accountId: bank?.id ?? '',
      amountCents: -9990,
      occurredOn: today,
      description: 'OPERADORA LUA',
    })
    await mockLedger.saveBill({
      id: 'net',
      name: 'Internet',
      amountCents: 9990,
      varies: false,
      cadence: 'monthly',
      firstDueOn: today,
      endsOn: null,
      categoryId: null,
      accountId: null,
      seriesKey: null,
    })
    await open('/contas-a-pagar')
    expect(await screen.findByText('É a mesma conta?')).toBeOnTheScreen()
    expect(screen.getByText('A pagar')).toBeOnTheScreen()
    await press('É a mesma: Internet e OPERADORA LUA')
    expect(await screen.findByText('Resolvidas')).toBeOnTheScreen()
    expect(screen.queryByText('É a mesma conta?')).toBeNull()

    const [row] = await screen.findAllByText('Internet')
    if (row === undefined) throw new Error('sem a conta')
    await fireEvent.press(row)
    await press('Voltar para em aberto')
    await waitFor(() => {
      expect(mockLedger.billBook.payments.map((p) => [p.billId, p.status])).toEqual([
        ['net', 'open'],
      ])
    })
    expect(await screen.findByText('A pagar')).toBeOnTheScreen()
    expect(screen.queryByText('Resolvidas')).toBeNull()
    await mockLedger.deleteBill('net')
  })
})
