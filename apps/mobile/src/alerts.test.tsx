import { act, fireEvent, screen, waitFor } from '@testing-library/react-native'
import { router } from 'expo-router'

import { canAlert, replaceAlerts, sendTestAlert } from './features/alerts/device.ts'
import { setAlertSettings } from './features/alerts/settings.ts'
import { prefs } from './lib/deviceStorage.ts'
import { renderApp } from './test/renderApp.tsx'

jest.mock('expo-local-authentication', () => ({
  SecurityLevel: { NONE: 0, SECRET: 1, BIOMETRIC_WEAK: 2, BIOMETRIC_STRONG: 3 },
  getEnrolledLevelAsync: () => Promise.resolve(0),
  authenticateAsync: () => Promise.resolve({ success: true }),
}))
jest.mock('./lib/env.ts', () => ({
  env: { supabase: null, webUrl: null, demo: true, version: '0.1.0' },
}))
jest.mock('./lib/deviceStorage.ts')

const mockPhone = { can: true, granted: false, opened: null as ((route: string) => void) | null }
jest.mock('./features/alerts/device.ts', () => ({
  canAlert: jest.fn(() => mockPhone.can),
  alertPermission: () =>
    Promise.resolve(!mockPhone.can ? 'missing' : mockPhone.granted ? 'granted' : 'ask'),
  askAlertPermission: jest.fn(() => Promise.resolve(mockPhone.granted)),
  replaceAlerts: jest.fn(() => Promise.resolve()),
  clearAlerts: () => Promise.resolve(),
  sendTestAlert: jest.fn(() => Promise.resolve()),
  onAlertOpened: (open: (route: string) => void) => {
    mockPhone.opened = open
    return () => undefined
  },
}))

async function openAlerts() {
  await renderApp()
  await fireEvent.press(await screen.findByText('Ver com dados inventados'))
  await screen.findByText(/^Livre por dia|^Sem folga/)
  await act(() => {
    router.push('/avisos')
  })
}
const isOn = (node: { props: Record<string, unknown> }) =>
  (node.props.accessibilityState as { checked: boolean }).checked
const bills = () => screen.findByRole('switch', { name: 'Contas e faturas' })

describe('avisos', () => {
  beforeEach(() => {
    mockPhone.can = true
    mockPhone.granted = false
  })

  it('sem a permissão nada liga; com ela, liga e abre as escolhas', async () => {
    await openAlerts()
    await fireEvent.press(await bills())
    expect(await screen.findByText(/^Sem a permissão do Android/)).toBeOnTheScreen()
    expect(isOn(await bills())).toBe(false)
    mockPhone.granted = true
    await fireEvent.press(await bills())
    await waitFor(() => {
      expect(isOn(screen.getByRole('switch', { name: 'Contas e faturas' }))).toBe(true)
    })
    expect(screen.getByText('Antes do vencimento')).toBeOnTheScreen()
    // Conta inventada nunca vira aviso de verdade.
    expect(replaceAlerts).not.toHaveBeenCalled()
    await fireEvent.press(screen.getByRole('button', { name: 'Mandar um aviso de teste' }))
    await waitFor(() => {
      expect(sendTestAlert).toHaveBeenCalledTimes(1)
    })
  })

  it('tocar no aviso abre a tela dele', async () => {
    await openAlerts()
    await screen.findByText('Me avise no celular')
    await act(() => {
      mockPhone.opened?.('/contas-a-pagar')
    })
    expect(await screen.findByText(/^Falta sair em /)).toBeOnTheScreen()
  })

  it('aplicativo antigo, sem a peça de avisos, explica em vez de quebrar', async () => {
    mockPhone.can = false
    expect(canAlert()).toBe(false)
    await openAlerts()
    expect(await screen.findByText('Este aplicativo ainda não avisa')).toBeOnTheScreen()
    expect(isOn(await bills())).toBe(false)
  })

  it('sem a peça de avisos, desligar o fechamento apaga também a escolha do celular', async () => {
    mockPhone.can = false
    await openAlerts()
    await screen.findByText('Cobrança repetida')
    await act(() => {
      setAlertSettings({ close: true })
    })
    const closing = () => screen.getByRole('switch', { name: 'Fechamento do mês' })
    expect(isOn(closing())).toBe(true)
    await fireEvent.press(closing())
    await waitFor(() => {
      expect(isOn(closing())).toBe(false)
    })
    expect(prefs.get('avisos')).toContain('"close":false')
  })
})
