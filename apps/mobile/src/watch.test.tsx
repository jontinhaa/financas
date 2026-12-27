/** Vigias, Telegram e apps conectados sem precisar do site. */
import { FakeAuthGateway } from '@financas/app-data/testing/fakeAuthGateway.ts'
import { CLAUDE_CLIENT, FakeConnectGateway } from '@financas/app-data/testing/fakeConnectGateway.ts'
import { FakeLedgerGateway } from '@financas/app-data/testing/fakeLedgerGateway.ts'
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native'
import { router, type Href } from 'expo-router'

import { renderApp } from './test/renderApp.tsx'

const mockAuth = new FakeAuthGateway()
const mockLedger = new FakeLedgerGateway()
const mockConnect = new FakeConnectGateway()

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
jest.mock('@financas/app-data/connect/data/supabaseConnections.ts', () => ({
  createSupabaseConnections: () => mockConnect,
}))

const bank = mockLedger.addAccount({ name: 'Banco Sol' })
const twice = ['2026-12-03', '2026-12-04'].map((occurredOn) =>
  mockLedger.addTransaction({
    accountId: bank.id,
    amountCents: -5590,
    occurredOn,
    description: 'Streaming',
  }),
)

describe('vigias', () => {
  it('o Início chama, a tela mostra a fala, marca como lido e dispensa', async () => {
    mockLedger.addAlert({
      monitorKey: 'duplicate_charge',
      payload: {
        type: 'duplicate_charge',
        accountId: bank.id,
        amountCents: 5590,
        transactions: twice.map((t) => ({ id: t.id, occurredOn: t.occurredOn })),
      },
    })
    await open('/')
    // O Início já diz o assunto, sem precisar abrir.
    await press(/^Cobrança repetida\?/)
    expect(await screen.findByText('Cobrança repetida?')).toBeOnTheScreen()
    await waitFor(() => {
      expect(mockLedger.alerts[0]?.readAt).not.toBeNull()
    })
    await press('Ver o lançamento')
    expect((await screen.findAllByText('Streaming')).length).toBeGreaterThan(0)
    await fireEvent.press(await screen.findByLabelText('Fechar'))
    await press('Dispensar: Cobrança repetida?')
    expect(await screen.findByText('Nenhum aviso por aqui')).toBeOnTheScreen()
    expect(mockLedger.dismissedAlerts).toHaveLength(1)
  })

  it('desliga um vigia; sem Telegram vinculado, oferece vincular', async () => {
    await open('/avisos')
    await fireEvent.press(await screen.findByRole('switch', { name: 'Gasto fora do normal' }))
    expect(await screen.findByText('Onça não avisa mais.')).toBeOnTheScreen()
    expect(mockLedger.monitors.find((m) => m.monitorKey === 'unusual_spend')?.enabled).toBe(false)
    expect(screen.getByRole('button', { name: /^Receber no Telegram/ })).toBeOnTheScreen()
  })
})

describe('telegram', () => {
  it('vincula, ajusta o silêncio e desvincula só depois de confirmar', async () => {
    await open('/telegram')
    await press('Vincular o Telegram')
    expect(await screen.findByText('/start token00000000000000001')).toBeOnTheScreen()
    mockLedger.telegram = {
      state: 'linked',
      linkedAt: '2026-12-10T12:00:00Z',
      quietStart: '22:00',
      quietEnd: '07:00',
    }
    await press('Já vinculei')
    await press(/^Horário de silêncio/)
    await fireEvent.changeText(await screen.findByLabelText('Das'), '2561')
    await press('Salvar')
    expect(await screen.findByText('Use hora e minuto, como 22:00.')).toBeOnTheScreen()
    await fireEvent.changeText(screen.getByLabelText('Das'), '2330')
    await press('Salvar')
    expect(await screen.findByText('Silêncio das 23:30 às 07:00.')).toBeOnTheScreen()
    await press(/^Desvincular/)
    expect(mockLedger.telegram.state).toBe('linked')
    await press('Desvincular o Telegram')
    expect(await screen.findByText('Lance e pergunte pelo Telegram')).toBeOnTheScreen()
    expect(mockLedger.telegram.state).toBe('unlinked')
  })
})

describe('apps conectados', () => {
  it('corta o acesso; se faltou o login esquecer, dá para terminar', async () => {
    mockConnect.grants.set(CLAUDE_CLIENT, '2026-12-01T12:00:00Z')
    mockConnect.consents.add(CLAUDE_CLIENT)
    await open('/apps-conectados')
    await press(/^Claude/)
    expect(mockConnect.grants.size).toBe(1)
    mockConnect.failNext = { revoke: 'network' }
    await press('Cortar acesso')
    expect(await screen.findByText(/^Não deu para cortar agora/)).toBeOnTheScreen()
    expect(mockConnect.grants.size).toBe(1)

    mockConnect.failNext = { forget: 'network' }
    await press('Cortar acesso')
    expect(await screen.findByText(/^O acesso já está cortado\. Faltou/)).toBeOnTheScreen()
    expect(mockConnect.grants.size).toBe(0)
    expect(mockConnect.consents.size).toBe(1)
    await press('Terminar')
    expect(await screen.findByText(/^Acesso cortado\. O Claude/)).toBeOnTheScreen()
    expect(mockConnect.consents.size).toBe(0)
    expect(await screen.findByText('Nenhum app conectado')).toBeOnTheScreen()
  })

  it('sem conseguir carregar, diz isso em vez de "nenhum app"', async () => {
    mockConnect.failNext = { list: 'network' }
    await open('/apps-conectados')
    expect(await screen.findByText(/^Não deu para carregar as conexões/)).toBeOnTheScreen()
    expect(screen.queryByText('Nenhum app conectado')).toBeNull()
    await press('Tentar de novo')
    expect(await screen.findByText('Nenhum app conectado')).toBeOnTheScreen()
  })
})
