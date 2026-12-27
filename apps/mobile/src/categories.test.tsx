/** Categorias, regras e tags sem precisar do site. */
import { FakeAuthGateway } from '@financas/app-data/testing/fakeAuthGateway.ts'
import { FakeLedgerGateway } from '@financas/app-data/testing/fakeLedgerGateway.ts'
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native'
import { router, type Href } from 'expo-router'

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

const press = async (name: string | RegExp) => {
  await fireEvent.press(await screen.findByRole('button', { name }))
}
async function open(href: Href) {
  mockAuth.addUser({ email: 'ana@exemplo.test' })
  mockAuth.current = { email: 'ana@exemplo.test', level: 'aal2' }
  await renderApp()
  await screen.findByRole('tab', { name: 'Início' })
  await act(() => {
    router.push(href)
  })
}

mockLedger.addAccount({ name: 'Banco Sol' })
mockLedger.rules.push({
  id: 'regra-1',
  pattern: 'feira do bairro',
  categoryId: mockLedger.category('Mercado').id,
  hits: 3,
  updatedAt: '2026-12-01T12:00:00Z',
})

describe('categorias', () => {
  it('cria dentro de outra, cobra o nome, e a mãe com filha ativa não é arquivada', async () => {
    await open('/categorias')
    await press('Nova categoria')
    await press('Criar categoria')
    expect(mockLedger.categories.some((c) => c.name === '')).toBe(false)
    await fireEvent.changeText(await screen.findByLabelText('Nome'), 'Feira')
    await press('Mercado')
    await press('Criar categoria')
    expect(await screen.findByText('Feira criada.')).toBeOnTheScreen()
    expect(mockLedger.category('Feira').parentId).toBe(mockLedger.category('Mercado').id)
    expect(
      await screen.findByRole('button', { name: 'Feira, dentro de Mercado' }),
    ).toBeOnTheScreen()

    await press('Mercado')
    await press('Arquivar')
    expect(await screen.findByText(/^Ela tem subcategorias ativas/)).toBeOnTheScreen()
    expect(mockLedger.category('Mercado').archivedAt).toBeNull()
  })

  it('renomeia, arquiva e traz de volta sem mexer nos lançamentos', async () => {
    await open('/categorias')
    await press('Transporte')
    await fireEvent.changeText(await screen.findByLabelText('Nome'), 'Diversão')
    await press('Salvar')
    expect(await screen.findByText('Diversão salva.')).toBeOnTheScreen()
    await press('Diversão')
    await press('Arquivar')
    await press('Ver arquivadas (1)')
    expect(mockLedger.category('Diversão').archivedAt).not.toBeNull()
    await press('Trazer Diversão de volta')
    await waitFor(() => {
      expect(mockLedger.category('Diversão').archivedAt).toBeNull()
    })
  })
})

describe('regras', () => {
  it('muda a categoria e desfaz; exclui e desfaz', async () => {
    const before = mockLedger.category('Mercado').id
    await open('/categorias/regras')
    await press(/^Feira do Bairro/)
    await press(/^Alimentação/)
    expect(await screen.findByText('Agora vai para Alimentação.')).toBeOnTheScreen()
    expect(mockLedger.rules[0]?.categoryId).toBe(mockLedger.category('Alimentação').id)
    await press('Desfazer')
    await waitFor(() => {
      expect(mockLedger.rules[0]?.categoryId).toBe(before)
    })
    await press(/^Feira do Bairro/)
    await press('Excluir a regra')
    expect(await screen.findByText('Nenhuma regra ainda')).toBeOnTheScreen()
    expect(mockLedger.rules).toHaveLength(0)
    await press('Desfazer')
    expect(await screen.findByRole('button', { name: /^Feira do Bairro/ })).toBeOnTheScreen()
    expect(mockLedger.rules[0]?.categoryId).toBe(before)
  })
})

describe('tags', () => {
  it('cria, recusa a repetida, e excluir pede confirmação', async () => {
    await open('/categorias/tags')
    await fireEvent.changeText(await screen.findByLabelText('Nova tag'), 'Viagem')
    await press('Criar: Nova tag')
    expect(await screen.findByRole('button', { name: 'Viagem' })).toBeOnTheScreen()
    await fireEvent.changeText(screen.getByLabelText('Nova tag'), 'viagem')
    await press('Criar: Nova tag')
    await waitFor(() => {
      expect(mockLedger.tags).toHaveLength(1)
    })
    await press('Viagem')
    expect(await screen.findByText(/Os lançamentos ficam\.$/)).toBeOnTheScreen()
    expect(mockLedger.tags).toHaveLength(1)
    await press('Excluir a tag')
    expect(await screen.findByText('Viagem saiu dos lançamentos.')).toBeOnTheScreen()
    expect(mockLedger.tags).toHaveLength(0)
  })
})
