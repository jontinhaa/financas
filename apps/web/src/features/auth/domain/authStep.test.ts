import { describe, expect, it } from 'vitest'

import {
  deriveAuthStep,
  matchesPath,
  PATHS,
  redirectFor,
  transactionPath,
  transactionsPath,
  type AuthSnapshot,
} from './authStep.ts'

const ready: AuthSnapshot = {
  status: 'signed_in',
  loadFailed: false,
  currentLevel: 'aal2',
  hasVerifiedFactor: true,
  passwordRecovery: false,
  recoveryCodesRemaining: 10,
  pendingRecoveryCodes: null,
  hasCurrentConsent: true,
}

describe('deriveAuthStep', () => {
  it('carregando e deslogado', () => {
    expect(deriveAuthStep({ ...ready, status: 'loading' })).toBe('loading')
    expect(deriveAuthStep({ ...ready, status: 'signed_out' })).toBe('signed_out')
  })

  it('sessão que não carregou inteira: erro, nunca deslogado nem ready', () => {
    expect(deriveAuthStep({ ...ready, loadFailed: true })).toBe('error')
    expect(deriveAuthStep({ ...ready, loadFailed: true, currentLevel: null })).toBe('error')
    expect(redirectFor('error', PATHS.recoveryCodes)).toBeNull()
  })

  it('com fator e sessão aal1: pede o código', () => {
    expect(deriveAuthStep({ ...ready, currentLevel: 'aal1' })).toBe('challenge_mfa')
  })

  it('sem fator: obriga a ativar o 2FA, mesmo em recuperação de senha', () => {
    expect(deriveAuthStep({ ...ready, currentLevel: 'aal1', hasVerifiedFactor: false })).toBe(
      'enroll_mfa',
    )
    expect(
      deriveAuthStep({
        ...ready,
        currentLevel: 'aal1',
        hasVerifiedFactor: false,
        passwordRecovery: true,
      }),
    ).toBe('enroll_mfa')
  })

  it('recuperação de senha só depois do 2FA', () => {
    expect(deriveAuthStep({ ...ready, currentLevel: 'aal1', passwordRecovery: true })).toBe(
      'challenge_mfa',
    )
    expect(deriveAuthStep({ ...ready, passwordRecovery: true })).toBe('reset_password')
  })

  it('códigos de recuperação: gerar quando não há nenhum, mostrar quando há pendentes', () => {
    expect(deriveAuthStep({ ...ready, recoveryCodesRemaining: 0 })).toBe('save_recovery_codes')
    expect(deriveAuthStep({ ...ready, pendingRecoveryCodes: ['AAAA-BBBB-CCCC'] })).toBe(
      'save_recovery_codes',
    )
  })

  it('política nova: pede o aceite', () => {
    expect(deriveAuthStep({ ...ready, hasCurrentConsent: false })).toBe('accept_policy')
  })

  it('aal2 sem os dados extras ainda: carregando, nunca ready por engano', () => {
    expect(deriveAuthStep({ ...ready, recoveryCodesRemaining: null })).toBe('loading')
    expect(deriveAuthStep({ ...ready, hasCurrentConsent: null })).toBe('loading')
  })

  it('tudo certo: ready', () => {
    expect(deriveAuthStep(ready)).toBe('ready')
  })
})

describe('redirectFor', () => {
  it('deslogado não entra no app', () => {
    expect(redirectFor('signed_out', PATHS.home)).toBe(PATHS.signIn)
    expect(redirectFor('signed_out', PATHS.settings)).toBe(PATHS.signIn)
    expect(redirectFor('signed_out', PATHS.signUp)).toBeNull()
  })

  it('aal1 com fator só vê o desafio e a recuperação', () => {
    expect(redirectFor('challenge_mfa', PATHS.home)).toBe(PATHS.challenge)
    expect(redirectFor('challenge_mfa', PATHS.useRecoveryCode)).toBeNull()
    expect(redirectFor('challenge_mfa', PATHS.enroll)).toBe(PATHS.challenge)
  })

  it('pronto não volta para as telas de entrada', () => {
    expect(redirectFor('ready', PATHS.signIn)).toBe(PATHS.home)
    expect(redirectFor('ready', '/qualquer-coisa')).toBe(PATHS.home)
  })

  it('link do e-mail e política abrem em qualquer passo', () => {
    expect(redirectFor('signed_out', PATHS.confirm)).toBeNull()
    expect(redirectFor('ready', PATHS.privacy)).toBeNull()
    expect(redirectFor('enroll_mfa', PATHS.privacy)).toBeNull()
  })
})

describe('telas do app (passo ready)', () => {
  it('abre as telas novas, inclusive a edição de um lançamento', () => {
    expect(redirectFor('ready', PATHS.transactions)).toBeNull()
    expect(redirectFor('ready', PATHS.newTransaction)).toBeNull()
    expect(redirectFor('ready', transactionPath('abc'))).toBeNull()
    expect(redirectFor('ready', PATHS.accounts)).toBeNull()
    expect(redirectFor('ready', PATHS.categories)).toBeNull()
  })

  it('o padrão com :id casa um segmento só, não vazio', () => {
    expect(matchesPath(PATHS.transaction, '/lancamentos/123')).toBe(true)
    expect(matchesPath(PATHS.transaction, '/lancamentos/')).toBe(false)
    expect(matchesPath(PATHS.transaction, '/lancamentos/1/2')).toBe(false)
    expect(redirectFor('ready', '/lancamentos/1/2')).toBe(PATHS.home)
  })

  it('quem não terminou o login não vê as telas novas', () => {
    expect(redirectFor('challenge_mfa', transactionPath('abc'))).toBe(PATHS.challenge)
    expect(redirectFor('signed_out', PATHS.accounts)).toBe(PATHS.signIn)
  })

  it('monta os caminhos com o parâmetro escapado', () => {
    expect(transactionPath('a/b')).toBe('/lancamentos/a%2Fb')
    expect(transactionsPath('2026-12')).toBe('/lancamentos?mes=2026-12')
  })
})

describe('volta depois dos códigos de recuperação', () => {
  it('quem gerou nos Ajustes volta para elas', () => {
    expect(redirectFor('ready', PATHS.recoveryCodes, PATHS.settings)).toBe(PATHS.settings)
  })

  it('sem destino, ou com destino fora do passo, vai para o Início', () => {
    expect(redirectFor('ready', PATHS.recoveryCodes)).toBe(PATHS.home)
    expect(redirectFor('ready', PATHS.recoveryCodes, PATHS.signIn)).toBe(PATHS.home)
  })

  it('o destino só vale saindo da tela dos códigos', () => {
    expect(redirectFor('ready', PATHS.signIn, PATHS.settings)).toBe(PATHS.home)
  })
})
