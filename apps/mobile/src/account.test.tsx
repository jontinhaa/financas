import {
  FakeAuthGateway,
  PASSWORD,
  VALID_TOTP,
} from '@financas/app-data/testing/fakeAuthGateway.ts'
import { FakeLedgerGateway } from '@financas/app-data/testing/fakeLedgerGateway.ts'
import { act, fireEvent, screen } from '@testing-library/react-native'
import { router, type Href } from 'expo-router'

import { renderApp } from './test/renderApp.tsx'

let mockAuth = new FakeAuthGateway()
const mockLedger = new FakeLedgerGateway()
const mockFiles: { name: string; text: string }[] = []

jest.mock('expo-local-authentication', () => ({
  SecurityLevel: { NONE: 0, SECRET: 1, BIOMETRIC_WEAK: 2, BIOMETRIC_STRONG: 3 },
  getEnrolledLevelAsync: () => Promise.resolve(0),
  authenticateAsync: () => Promise.resolve({ success: true }),
}))
jest.mock('./lib/env.ts', () => ({
  env: { supabase: { url: 'x', key: 'y' }, webUrl: null, demo: false, version: '0.1.0' },
}))
jest.mock('./lib/supabase.ts', () => ({ createSupabase: () => ({}) }))
jest.mock('@financas/app-data/auth/data/supabaseAuthGateway.ts', () => ({
  // O app guarda a porta uma vez só; cada teste troca a conta por trás dela.
  createSupabaseAuthGateway: () =>
    new Proxy({}, { get: (_, name) => Reflect.get(mockAuth, name) as unknown }),
}))
jest.mock('@financas/app-data/ledger/data/supabaseLedgerGateway.ts', () => ({
  createSupabaseLedgerGateway: () => mockLedger,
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
const openInside = async (href: Href) => {
  mockAuth.current = { email: EMAIL, level: 'aal2' }
  await renderApp()
  await screen.findByRole('tab', { name: 'Início' })
  await act(() => {
    router.push(href)
  })
}

describe('conta sem precisar do site', () => {
  beforeEach(() => {
    mockAuth = new FakeAuthGateway()
    mockAuth.addUser({ email: EMAIL })
    mockFiles.length = 0
  })

  it('perdeu o autenticador: código de recuperação, 2FA novo, lote novo guardado e dentro', async () => {
    mockAuth.current = { email: EMAIL, level: 'aal1' }
    await renderApp()
    await press('Perdi o acesso ao autenticador')
    await type('Código de recuperação', 'abcd')
    await press('Usar o código')
    expect(await screen.findByText('Use um código no formato XXXX-XXXX-XXXX.')).toBeOnTheScreen()
    await type('Código de recuperação', 'ABCD-EFGH-JK22')
    await press('Usar o código')

    expect(await screen.findByText('JBSW Y3DP EHPK 3PXP')).toBeOnTheScreen()
    await type('Código de 6 números', VALID_TOTP)

    expect(await screen.findByText('ABCD-EFGH-JK33')).toBeOnTheScreen()
    const go = screen.getByRole('button', { name: 'Continuar' })
    expect(go).toBeDisabled()
    await press('Salvar os códigos num arquivo')
    expect(mockFiles[0]?.text).toContain('ABCD-EFGH-JK22')
    await fireEvent.press(screen.getByRole('checkbox', { name: /^Guardei os códigos/ }))
    await press('Continuar')
    expect(await screen.findByRole('tab', { name: 'Início' })).toBeOnTheScreen()
    // Um lote só: gerar outro na saída apagaria o que a pessoa acabou de guardar.
    expect(mockAuth.regenerateCalls).toBe(1)
  })

  it('troca a senha só com as duas iguais e dentro da regra', async () => {
    await openInside('/seguranca')
    await press(/^Trocar a senha/)
    await type('Senha nova', 'curta')
    await type('Repita a senha nova', 'outra')
    await press('Trocar a senha')
    expect(await screen.findByText('A senha ainda não cumpre a regra.')).toBeOnTheScreen()
    await type('Senha nova', 'Outra-Senha-2027')
    await type('Repita a senha nova', 'Outra-Senha-2027')
    await press('Trocar a senha')
    expect(await screen.findByText(/^Senha trocada\./)).toBeOnTheScreen()
    expect(mockAuth.users.get(EMAIL)?.password).not.toBe(PASSWORD)
  })

  it('códigos novos voltam para Segurança; o limite de lotes diz a hora', async () => {
    await openInside('/seguranca')
    await press(/^Códigos de recuperação/)
    mockAuth.failNextRegenerate = true
    await press('Gerar novos códigos')
    expect(await screen.findByText(/^Você já gerou 5 lotes/)).toBeOnTheScreen()
    await press('Gerar novos códigos')
    await fireEvent.press(await screen.findByRole('checkbox', { name: /^Guardei os códigos/ }))
    await press('Continuar')
    expect(await screen.findByText('O que aconteceu na conta')).toBeOnTheScreen()
    expect(mockAuth.users.get(EMAIL)?.codesConfirmed).toBe(true)
    await press('Voltar')
    expect(await screen.findByRole('tab', { name: 'Início' })).toBeOnTheScreen()
  })

  it('poucos códigos pede para gerar outros; o histórico falha com saída e abre aos poucos', async () => {
    mockAuth.addUser({ email: EMAIL, recoveryCodes: ['ABCD-EFGH-JK22', 'ABCD-EFGH-JK33'] })
    mockAuth.listSecurityEvents = () => Promise.resolve({ ok: false, error: 'network' })
    await openInside('/seguranca')
    expect(await screen.findByText('2 de 10 ainda valem. Gere novos.')).toBeOnTheScreen()
    mockAuth.listSecurityEvents = () =>
      Promise.resolve({
        ok: true,
        value: Array.from({ length: 7 }, (_, i) => ({
          id: String(i),
          event: i === 0 ? 'evento_que_o_app_nao_conhece' : 'data_exported',
          createdAt: '2026-12-01T12:00:00Z',
        })) as never,
      })
    await press('Tentar de novo')
    expect(await screen.findByText('Outra mudança na conta')).toBeOnTheScreen()
    expect(screen.getAllByText('Dados exportados')).toHaveLength(4)
    await press('Ver os 7')
    expect(screen.getAllByText('Dados exportados')).toHaveLength(6)
  })

  it('exporta tudo num arquivo com a data', async () => {
    await openInside('/seus-dados')
    await fireEvent.press(await screen.findByRole('radio', { name: 'Tudo' }))
    await press(/^Salvar no celular/)
    expect(await screen.findByText(/^Pronto: fin4n-meus-dados-/)).toBeOnTheScreen()
    expect(mockFiles[0]?.name).toMatch(/^fin4n-meus-dados-\d{4}-\d{2}-\d{2}\.json$/)
    expect(JSON.parse(mockFiles[0]?.text ?? '')).toEqual({ format_version: 1 })
  })

  it('leva só os lançamentos numa planilha, e não entrega uma pela metade', async () => {
    await openInside('/seus-dados')
    // A resposta de teste não tem os lançamentos: melhor avisar do que salvar vazia.
    await press(/^Salvar no celular/)
    expect(await screen.findByText(/^Não consegui montar a planilha/)).toBeOnTheScreen()
    mockAuth.exportData = () =>
      Promise.resolve({
        ok: true,
        value: {
          accounts: [{ id: 'a', name: 'Banco Teste' }],
          categories: [],
          tags: [],
          transaction_tags: [],
          transactions: [
            {
              id: 't',
              account_id: 'a',
              category_id: null,
              amount_cents: -1234,
              occurred_on: '2026-12-01',
              description: 'Padaria',
              transfer_id: null,
            },
          ],
        },
      })
    await press(/^Salvar no celular/)
    expect(await screen.findByText(/^Pronto: fin4n-lancamentos-/)).toBeOnTheScreen()
    expect(mockFiles.at(-1)?.name).toMatch(/^fin4n-lancamentos-\d{4}-\d{2}-\d{2}\.csv$/)
    expect(mockFiles.at(-1)?.text).toContain('01/12/2026;Padaria;-12,34;Gasto;Banco Teste')
  })

  it('excluir pede o e-mail certo e o código de novo antes de apagar', async () => {
    await openInside('/seus-dados')
    await press(/^Excluir a conta/)
    await type(/^Digite o e-mail da conta/, 'outra@exemplo.test')
    await press('Excluir a minha conta')
    expect(await screen.findByText('O e-mail digitado não é o desta conta.')).toBeOnTheScreen()
    expect(mockAuth.users.has(EMAIL)).toBe(true)

    mockAuth.requireReauthOnDelete = true
    await type(/^Digite o e-mail da conta/, EMAIL)
    await press('Excluir a minha conta')
    // Completar o código não apaga sozinho: falta o toque.
    await type('Código de 6 números', VALID_TOTP)
    expect(mockAuth.users.has(EMAIL)).toBe(true)
    await press('Confirmar e excluir')
    expect(await screen.findByText(/^Conta excluída\./)).toBeOnTheScreen()
    expect(mockAuth.users.has(EMAIL)).toBe(false)
  })

  it('sai de todos os aparelhos e avisa na entrada', async () => {
    await openInside('/seguranca')
    await press('Sair de todos os aparelhos')
    expect(await screen.findByText(/saímos da sua conta em todos os aparelhos/)).toBeOnTheScreen()
  })
})
