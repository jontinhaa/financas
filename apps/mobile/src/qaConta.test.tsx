/** QA do APK: o que veio do site, sem internet, com valores escondidos e no meio do caminho. */
import { FakeAuthGateway, VALID_TOTP } from '@financas/app-data/testing/fakeAuthGateway.ts'
import { FakeConnectGateway } from '@financas/app-data/testing/fakeConnectGateway.ts'
import { FakeLedgerGateway } from '@financas/app-data/testing/fakeLedgerGateway.ts'
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native'
import { router, type Href } from 'expo-router'

import { forgetReturn } from './features/auth/afterCodes.ts'
import { renderApp } from './test/renderApp.tsx'

let mockAuth = new FakeAuthGateway()
const mockLedger = new FakeLedgerGateway()
const mockConnect = new FakeConnectGateway()
const mockFiles: { name: string; text: string }[] = []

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
  createSupabaseAuthGateway: () =>
    new Proxy({}, { get: (_, name) => Reflect.get(mockAuth, name) as unknown }),
}))
jest.mock('@financas/app-data/ledger/data/supabaseLedgerGateway.ts', () => ({
  createSupabaseLedgerGateway: () => mockLedger,
}))
jest.mock('@financas/app-data/connect/data/supabaseConnections.ts', () => ({
  createSupabaseConnections: () => mockConnect,
}))
jest.mock('./lib/deviceStorage.ts')
jest.mock('./lib/files.ts', () => ({
  forgetOutbox: () => Promise.resolve(),
  saveToPhone: (name: string, _type: string, text: string) => {
    mockFiles.push({ name, text })
    return Promise.resolve('saved')
  },
  sendFile: () => Promise.resolve(false),
}))

const EMAIL = 'ana@exemplo.test'
const press = async (name: string | RegExp) => {
  await fireEvent.press(await screen.findByRole('button', { name }))
}
const type = async (label: string | RegExp, text: string) => {
  await fireEvent.changeText(await screen.findByLabelText(label), text)
}
/** O relógio do teste é de mentira: anda à mão. */
const clock = jest as unknown as { advanceTimersByTimeAsync: (ms: number) => Promise<void> }
const wait = (ms: number) =>
  act(async () => {
    await clock.advanceTimersByTimeAsync(ms)
  })
const openInside = async (href: Href) => {
  mockAuth.current = { email: EMAIL, level: 'aal2' }
  await renderApp()
  await screen.findByRole('tab', { name: 'Início' })
  await act(() => {
    router.push(href)
  })
}

describe('QA: conta no app', () => {
  beforeEach(() => {
    mockAuth = new FakeAuthGateway()
    mockAuth.addUser({ email: EMAIL })
    mockLedger.offline = false
    mockFiles.length = 0
    // Cada teste é o app recém-aberto: o caminho de volta mora só na memória.
    forgetReturn()
  })

  it('X3 código pedido antes do e-mail: errou o e-mail, dá para corrigir', async () => {
    await openInside('/seus-dados')
    await press(/^Excluir a conta/)
    // O servidor confere os 10 minutos do 2FA antes do e-mail.
    mockAuth.requireReauthOnDelete = true
    await type(/^Digite o e-mail da conta/, 'anna@exemplo.test')
    await press('Excluir a minha conta')
    await type('Código de 6 números', VALID_TOTP)
    await press('Confirmar e excluir')
    expect(await screen.findByText('O e-mail digitado não é o desta conta.')).toBeOnTheScreen()
    expect(mockAuth.users.has(EMAIL)).toBe(true)
    expect(screen.queryByLabelText(/^Digite o e-mail da conta/)).not.toBeNull()
  })

  it('X4 salvou os códigos num arquivo: a tela diz que salvou', async () => {
    await openInside('/seguranca')
    await press(/^Códigos de recuperação/)
    await press('Gerar novos códigos')
    await press('Salvar os códigos num arquivo')
    expect(mockFiles).toHaveLength(1)
    await waitFor(
      () => {
        expect(screen.queryByText(/salv[oa]s? (n|em)|arquivo (est|fic|salvo)/i)).not.toBeNull()
      },
      { timeout: 1500 },
    )
  })

  it('X5 gerou códigos novos e saiu: a próxima entrada abre no Início', async () => {
    await openInside('/seguranca')
    await press(/^Códigos de recuperação/)
    await press('Gerar novos códigos')
    await screen.findByRole('button', { name: 'Salvar os códigos num arquivo' })
    await press('Sair da conta')
    await type('E-mail', EMAIL)
    await type('Senha', mockAuth.users.get(EMAIL)?.password ?? '')
    await press('Entrar')
    await type('Código de 6 números', VALID_TOTP)
    await fireEvent.press(await screen.findByRole('checkbox', { name: /^Guardei os códigos/ }))
    await press('Continuar')
    await wait(3000)
    expect(screen.queryByText('O que aconteceu na conta')).toBeNull()
  })

  it('X1 sair de todos sem o servidor: diz que continuam, fica dentro, e tentar de novo sai', async () => {
    await openInside('/seguranca')
    mockAuth.failGlobalSignOut = true
    await press('Sair de todos os aparelhos')
    expect(await screen.findByText(/os outros aparelhos continuam conectados/)).toBeOnTheScreen()
    expect(mockAuth.current).not.toBeNull()
    expect(mockAuth.signOuts).toEqual([])
    mockAuth.failGlobalSignOut = false
    await press('Sair de todos os aparelhos')
    expect(await screen.findByText(/saímos da sua conta em todos os aparelhos/)).toBeOnTheScreen()
    expect(mockAuth.signOuts).toEqual(['global'])
  })

  it('lançamento recusado não deixa exportar pela metade, e o texto diz o que fazer', async () => {
    mockLedger.addAccount({ name: 'Banco Recusa' })
    mockLedger.createTransaction = () => Promise.resolve({ ok: false, error: 'not_found' })
    await openInside('/lancar')
    await type('Descrição', 'Ônibus')
    for (const key of ['5', '0', '0']) await press(key)
    mockLedger.createTransaction = () => Promise.resolve({ ok: false, error: 'network' })
    await press('Lançar')
    await screen.findByText(/^Ônibus, R\$ 5,00/)
    mockLedger.createTransaction = () => Promise.resolve({ ok: false, error: 'not_found' })
    await wait(20_000)
    await act(() => {
      router.push('/seus-dados')
    })
    await press(/^Salvar no celular/)
    expect(await screen.findByText(/^Tem lançamento que não foi aceito/)).toBeOnTheScreen()
    expect(mockFiles).toHaveLength(0)
  })

  const screens: [Href, RegExp][] = [
    ['/categorias', /Mercado/],
    ['/categorias/regras', /Regras/],
    ['/categorias/tags', /Tags/],
    ['/vigias', /Vigias/],
    ['/avisos', /Cobrança repetida|Avisos/],
    ['/telegram', /Telegram/],
    ['/dividas', /Calcular/],
    ['/seguranca', /Segurança/],
    ['/seus-dados', /Seus dados/],
    ['/apps-conectados', /Apps conectados/],
  ]
  for (const [href, text] of screens) {
    it(`sem internet, ${JSON.stringify(href)} abre e não fica carregando`, async () => {
      mockLedger.addAccount({ name: `Banco Sol ${String(Math.random())}` })
      mockAuth.current = { email: EMAIL, level: 'aal2' }
      await renderApp()
      await screen.findByRole('tab', { name: 'Início' })
      mockLedger.offline = true
      await act(() => {
        router.push(href)
      })
      await wait(8000)
      expect(screen.queryAllByText(text).length).toBeGreaterThan(0)
      expect(screen.queryByLabelText(/^Carregando/)).toBeNull()
      expect(screen.queryByText('Carregando…')).toBeNull()
    })
  }

  it('sem internet, criar tag diz que falta conexão e não finge que criou', async () => {
    mockAuth.current = { email: EMAIL, level: 'aal2' }
    await renderApp()
    await screen.findByRole('tab', { name: 'Início' })
    await act(() => {
      router.push('/categorias/tags')
    })
    mockLedger.offline = true
    await type('Nova tag', 'viagem')
    await fireEvent(await screen.findByLabelText('Nova tag'), 'submitEditing')
    expect((await screen.findAllByText(/conexão|internet/i)).length).toBeGreaterThan(0)
    expect(mockLedger.tags).toHaveLength(0)
  })
})
