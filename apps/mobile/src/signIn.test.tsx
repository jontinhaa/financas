import {
  FakeAuthGateway,
  PASSWORD,
  VALID_TOTP,
} from '@financas/app-data/testing/fakeAuthGateway.ts'
import { FakeLedgerGateway } from '@financas/app-data/testing/fakeLedgerGateway.ts'
import { fireEvent, screen } from '@testing-library/react-native'

import { renderApp } from './test/renderApp.tsx'

const mockAuth = new FakeAuthGateway()
const mockLedger = new FakeLedgerGateway()
const mockLock = { level: 0, success: false, asked: 0 }

jest.mock('expo-local-authentication', () => ({
  SecurityLevel: { NONE: 0, SECRET: 1, BIOMETRIC_WEAK: 2, BIOMETRIC_STRONG: 3 },
  getEnrolledLevelAsync: () => Promise.resolve(mockLock.level),
  authenticateAsync: () => {
    mockLock.asked += 1
    return Promise.resolve({ success: mockLock.success })
  },
}))
jest.mock('./lib/env.ts', () => ({
  env: { supabase: { url: 'x', key: 'y' }, webUrl: null, demo: false, version: '0.1.0' },
}))
jest.mock('./lib/supabase.ts', () => ({ createSupabase: () => ({}) }))
jest.mock('@financas/app-data/auth/data/supabaseAuthGateway.ts', () => ({
  createSupabaseAuthGateway: () => mockAuth,
}))
jest.mock('@financas/app-data/ledger/data/supabaseLedgerGateway.ts', () => ({
  createSupabaseLedgerGateway: () => mockLedger,
}))
jest.mock('./lib/deviceStorage.ts')

describe('entrada', () => {
  beforeEach(() => {
    mockAuth.current = null
    mockAuth.addUser({ email: 'ana@exemplo.test' })
    mockLock.level = 0
    mockLock.success = false
    mockLock.asked = 0
  })

  it('senha e código abrem o Início; erro de senha é dito', async () => {
    await renderApp()
    const email = await screen.findByLabelText('E-mail')
    expect(screen.queryByText('Ver com dados inventados')).toBeNull()
    await fireEvent.changeText(email, 'ana@exemplo.test')
    await fireEvent.changeText(screen.getByLabelText('Senha'), 'errada')
    await fireEvent.press(screen.getByRole('button', { name: 'Entrar' }))
    expect(
      await screen.findByText('E-mail ou senha não conferem. Confira e tente de novo.'),
    ).toBeOnTheScreen()

    await fireEvent.changeText(screen.getByLabelText('Senha'), PASSWORD)
    await fireEvent.press(screen.getByRole('button', { name: 'Entrar' }))
    const code = await screen.findByLabelText('Código de 6 números')
    await fireEvent.changeText(code, VALID_TOTP)
    expect(await screen.findByRole('tab', { name: 'Início' })).toBeOnTheScreen()
    // Acabou de entrar com senha e código: não pede a digital em seguida.
    expect(mockLock.asked).toBe(0)
  })

  it('com a sessão guardada, abre bloqueado até a digital', async () => {
    mockAuth.current = { email: 'ana@exemplo.test', level: 'aal2' }
    mockLock.level = 3
    await renderApp()
    expect(await screen.findByText('O Fin4n está bloqueado.')).toBeOnTheScreen()
    expect(mockLock.asked).toBe(1)
    expect(screen.queryByRole('tab', { name: 'Início' })).toBeNull()

    mockLock.success = true
    await fireEvent.press(screen.getByText('Desbloquear'))
    expect(await screen.findByRole('tab', { name: 'Início' })).toBeOnTheScreen()
    expect(screen.queryByText('O Fin4n está bloqueado.')).toBeNull()
  })
})
