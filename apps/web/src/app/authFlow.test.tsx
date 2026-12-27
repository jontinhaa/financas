/**
 * Fluxos de autenticação pela interface, ponta a ponta, com o gateway falso.
 * Cobrem o guard (StepGate), as telas e o provedor de sessão juntos.
 */
import { screen, waitFor } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { PATHS } from '@financas/app-data/auth/domain/authStep.ts'
import { PRIVACY_POLICY_VERSION } from '@financas/app-data/legal/policy.ts'
import {
  FakeAuthGateway,
  PASSWORD,
  VALID_TOTP,
} from '@financas/app-data/testing/fakeAuthGateway.ts'
import { renderApp } from '../test/renderApp.tsx'

async function heading(name: string | RegExp) {
  return screen.findByRole('heading', { level: 1, name })
}

describe('guard de rotas', () => {
  it('deslogado é levado para Entrar', async () => {
    const { router } = renderApp(PATHS.settings)
    await heading('Entrar')
    expect(router.state.location.pathname).toBe(PATHS.signIn)
  })

  it('a política abre sem login', async () => {
    renderApp(PATHS.privacy)
    await heading('Política de privacidade')
  })
})

describe('entrar', () => {
  it('senha errada mostra erro genérico, sem dizer se o e-mail existe', async () => {
    const gateway = new FakeAuthGateway()
    gateway.addUser()
    const { user } = renderApp(PATHS.signIn, gateway)
    await heading('Entrar')

    await user.type(screen.getByLabelText('E-mail'), 'ana@exemplo.test')
    await user.type(screen.getByLabelText('Senha'), 'errada')
    await user.click(screen.getByRole('button', { name: 'Entrar' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('E-mail ou senha não conferem')
  })

  it('campos vazios: erro no campo e foco nele', async () => {
    const { user } = renderApp(PATHS.signIn)
    await heading('Entrar')
    await user.click(screen.getByRole('button', { name: 'Entrar' }))

    const email = screen.getByLabelText('E-mail')
    expect(email).toHaveAttribute('aria-invalid', 'true')
    expect(email).toHaveAccessibleDescription('Informe o e-mail.')
    expect(email).toHaveFocus()
  })

  it('senha certa → código do 2FA → app', async () => {
    const gateway = new FakeAuthGateway()
    gateway.addUser()
    const { user, router } = renderApp(PATHS.signIn, gateway)
    await heading('Entrar')

    await user.type(screen.getByLabelText('E-mail'), 'ana@exemplo.test')
    await user.type(screen.getByLabelText('Senha'), PASSWORD)
    await user.click(screen.getByRole('button', { name: 'Entrar' }))

    await heading('Código do 2FA')
    await user.type(screen.getByLabelText('Código do app autenticador'), '000000')
    await user.click(screen.getByRole('button', { name: 'Confirmar' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Código não confere')

    await user.clear(screen.getByLabelText('Código do app autenticador'))
    await user.type(screen.getByLabelText('Código do app autenticador'), VALID_TOTP)
    await user.click(screen.getByRole('button', { name: 'Confirmar' }))

    await heading('Início')
    expect(router.state.location.pathname).toBe(PATHS.home)
  })
})

describe('primeiro acesso', () => {
  it('ativa o 2FA, guarda os códigos, aceita a política e chega ao app', async () => {
    const gateway = new FakeAuthGateway()
    gateway.addUser({ factor: 'none', recoveryCodes: [], consentVersion: null })
    const { user } = renderApp(PATHS.signIn, gateway)
    await heading('Entrar')

    await user.type(screen.getByLabelText('E-mail'), 'ana@exemplo.test')
    await user.type(screen.getByLabelText('Senha'), PASSWORD)
    await user.click(screen.getByRole('button', { name: 'Entrar' }))

    await heading('Ative o 2FA')
    expect(await screen.findByAltText(/QR code/)).toBeInTheDocument()
    await user.type(screen.getByLabelText('Código do app autenticador'), VALID_TOTP)
    await user.click(screen.getByRole('button', { name: 'Ativar 2FA' }))

    await heading('Guarde seus códigos de recuperação')
    expect(await screen.findAllByText(/^ABCD-EFGH-JK\d\d$/)).toHaveLength(10)
    const continueButton = screen.getByRole('button', { name: 'Continuar' })
    expect(continueButton).toBeDisabled()
    await user.click(screen.getByLabelText('Guardei os códigos num lugar seguro.'))
    await user.click(continueButton)

    // O aceite é gravado aqui, na hora do clique, e não a partir do cadastro.
    await heading('Política de privacidade')
    expect(gateway.users.get('ana@exemplo.test')?.codesConfirmed).toBe(true)
    expect(gateway.consents).toEqual([])
    await user.click(screen.getByLabelText('Li e aceito a política de privacidade.'))
    await user.click(screen.getByRole('button', { name: 'Continuar' }))

    await heading('Início')
    expect(gateway.consents).toEqual([{ version: PRIVACY_POLICY_VERSION, granted: true }])
  })

  it('"Continuar" nos códigos não gera outro lote enquanto a sessão recarrega', async () => {
    const gateway = new FakeAuthGateway()
    gateway.addUser({ codesConfirmed: false, consentVersion: null })
    gateway.current = { email: 'ana@exemplo.test', level: 'aal2' }
    const { user } = renderApp(PATHS.home, gateway)

    await heading('Guarde seus códigos de recuperação')
    expect(await screen.findAllByText(/^ABCD-EFGH-JK\d\d$/)).toHaveLength(10)
    gateway.loadDelayMs = 50
    await user.click(screen.getByLabelText('Guardei os códigos num lugar seguro.'))
    await user.click(screen.getByRole('button', { name: 'Continuar' }))

    await heading('Política de privacidade')
    expect(gateway.regenerateCalls).toBe(1)
    expect(gateway.users.get('ana@exemplo.test')?.codesConfirmed).toBe(true)
  })

  it('recarregou antes de guardar os códigos: gera outro lote, não pula o passo', async () => {
    const gateway = new FakeAuthGateway()
    gateway.addUser({ codesConfirmed: false })
    gateway.current = { email: 'ana@exemplo.test', level: 'aal2' }
    renderApp(PATHS.home, gateway)

    await heading('Guarde seus códigos de recuperação')
    expect(await screen.findAllByText(/^ABCD-EFGH-JK\d\d$/)).toHaveLength(10)
  })

  it('falha ao gerar os códigos: mostra o erro e deixa tentar de novo', async () => {
    const gateway = new FakeAuthGateway()
    gateway.addUser({ recoveryCodes: [], codesConfirmed: false })
    gateway.current = { email: 'ana@exemplo.test', level: 'aal2' }
    gateway.failNextRegenerate = true
    const { user } = renderApp(PATHS.home, gateway)

    await heading('Guarde seus códigos de recuperação')
    expect(await screen.findByRole('alert')).toHaveTextContent('Dá para gerar de novo às')
    expect(screen.getByRole('button', { name: 'Sair' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Tentar de novo' }))
    expect(await screen.findAllByText(/^ABCD-EFGH-JK\d\d$/)).toHaveLength(10)
  })

  it('servidor sem resposta: não desloga e deixa tentar de novo', async () => {
    const gateway = new FakeAuthGateway()
    gateway.addUser()
    gateway.current = { email: 'ana@exemplo.test', level: 'aal2' }
    gateway.failNextLoad = true
    const { user } = renderApp(PATHS.home, gateway)

    await heading('Sem resposta do servidor')
    await user.click(screen.getByRole('button', { name: 'Tentar de novo' }))
    await heading('Início')
  })

  it('política nova: pede o aceite de novo', async () => {
    const gateway = new FakeAuthGateway()
    gateway.addUser({ consentVersion: '2020-01-01' })
    gateway.current = { email: 'ana@exemplo.test', level: 'aal2' }
    const { user } = renderApp(PATHS.home, gateway)

    await heading('Política de privacidade')
    const button = screen.getByRole('button', { name: 'Continuar' })
    expect(button).toBeDisabled()
    await user.click(screen.getByLabelText('Li e aceito a política de privacidade.'))
    await user.click(button)

    await heading('Início')
  })
})

describe('cadastro', () => {
  it('valida a senha antes de enviar', async () => {
    const { user, gateway } = renderApp(PATHS.signUp)
    await heading('Criar conta')

    await user.type(screen.getByLabelText('E-mail'), 'nova@exemplo.test')
    await user.type(screen.getByLabelText('Senha'), 'fraca')
    await user.click(screen.getByRole('button', { name: 'Criar conta' }))

    expect(screen.getByLabelText('Senha')).toHaveAttribute('aria-invalid', 'true')
    expect(gateway.users.has('nova@exemplo.test')).toBe(false)
  })

  it('cadastro certo leva a "confira seu e-mail"', async () => {
    const { user, gateway } = renderApp(PATHS.signUp)
    await heading('Criar conta')

    await user.type(screen.getByLabelText('E-mail'), 'nova@exemplo.test')
    await user.type(screen.getByLabelText('Senha'), PASSWORD)
    await user.click(screen.getByRole('button', { name: 'Criar conta' }))

    await heading('Confira seu e-mail')
    expect(gateway.users.get('nova@exemplo.test')?.confirmed).toBe(false)
  })

  it('cadastro fechado responde igual ao cadastro certo (não revela a lista)', async () => {
    const gateway = new FakeAuthGateway()
    gateway.signupClosed = true
    const { user } = renderApp(PATHS.signUp, gateway)
    await heading('Criar conta')

    await user.type(screen.getByLabelText('E-mail'), 'nova@exemplo.test')
    await user.type(screen.getByLabelText('Senha'), PASSWORD)
    await user.click(screen.getByRole('button', { name: 'Criar conta' }))

    await heading('Confira seu e-mail')
    expect(gateway.users.has('nova@exemplo.test')).toBe(false)
  })
})

describe('links de e-mail', () => {
  it('link de confirmação válido abre o passo do 2FA', async () => {
    const gateway = new FakeAuthGateway()
    gateway.addUser({ confirmed: false, factor: 'none' })
    gateway.links.set('token-bom', { email: 'ana@exemplo.test', type: 'email' })
    renderApp(`${PATHS.confirm}?token_hash=token-bom&type=email`, gateway)

    await heading('Ative o 2FA')
  })

  it('link inválido explica e oferece caminhos', async () => {
    renderApp(`${PATHS.confirm}?token_hash=velho&type=email`)
    await heading('Link não funcionou')
    expect(screen.getByRole('alert')).toHaveTextContent('venceu ou já foi usado')
  })

  it('link sem parâmetros também é recusado', async () => {
    renderApp(PATHS.confirm)
    await heading('Link não funcionou')
  })

  it('esqueci a senha: link → código do 2FA → senha nova → app', async () => {
    const gateway = new FakeAuthGateway()
    gateway.addUser()
    gateway.links.set('token-senha', { email: 'ana@exemplo.test', type: 'recovery' })
    const { user } = renderApp(`${PATHS.confirm}?token_hash=token-senha&type=recovery`, gateway)

    await heading('Código do 2FA')
    await user.type(screen.getByLabelText('Código do app autenticador'), VALID_TOTP)
    await user.click(screen.getByRole('button', { name: 'Confirmar' }))

    await heading('Senha nova')
    await user.type(screen.getByLabelText('Senha nova'), 'Outra-Senha-2026')
    await user.type(screen.getByLabelText('Repita a senha nova'), 'Outra-Senha-2026')
    await user.click(screen.getByRole('button', { name: 'Salvar senha nova' }))

    await heading('Início')
    expect(gateway.users.get('ana@exemplo.test')?.password).toBe('Outra-Senha-2026')
  })
})

describe('perdi o celular', () => {
  it('código de recuperação desliga o 2FA antigo e pede um novo', async () => {
    const gateway = new FakeAuthGateway()
    gateway.addUser()
    gateway.current = { email: 'ana@exemplo.test', level: 'aal1' }
    const { user } = renderApp(PATHS.challenge, gateway)

    await heading('Código do 2FA')
    await user.click(screen.getByRole('link', { name: 'Perdi o acesso ao app autenticador' }))
    await heading('Usar código de recuperação')

    await user.type(screen.getByLabelText('Código de recuperação'), 'zzzz-zzzz-zzzz')
    await user.click(screen.getByRole('button', { name: 'Usar código' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Código não confere')

    await user.clear(screen.getByLabelText('Código de recuperação'))
    await user.type(screen.getByLabelText('Código de recuperação'), 'abcd efgh jk22')
    await user.click(screen.getByRole('button', { name: 'Usar código' }))

    await heading('Ative o 2FA')
    // O resto do lote foi descartado: depois do 2FA novo, o app pede um lote novo.
    expect(gateway.users.get('ana@exemplo.test')?.recoveryCodes).toEqual([])
  })
})

describe('configurações', () => {
  it('excluir conta pede o código de novo quando a verificação é antiga', async () => {
    const gateway = new FakeAuthGateway()
    gateway.addUser()
    gateway.current = { email: 'ana@exemplo.test', level: 'aal2' }
    gateway.requireReauthOnDelete = true
    const { user } = renderApp(PATHS.settings, gateway)

    await heading('Ajustes')
    await user.type(
      screen.getByLabelText('Digite o e-mail da conta para confirmar'),
      'ana@exemplo.test',
    )
    await user.click(screen.getByRole('button', { name: 'Excluir minha conta' }))

    await user.type(await screen.findByLabelText('Código do app autenticador'), VALID_TOTP)
    await user.click(screen.getByRole('button', { name: 'Confirmar e excluir' }))

    await heading('Entrar')
    expect(screen.getByText(/Conta excluída/)).toBeInTheDocument()
    expect(gateway.users.has('ana@exemplo.test')).toBe(false)
  })

  it('gerar códigos novos aqui volta para os Ajustes depois do "Guardei"', async () => {
    const gateway = new FakeAuthGateway()
    gateway.addUser()
    gateway.current = { email: 'ana@exemplo.test', level: 'aal2' }
    const { user, router } = renderApp(PATHS.settings, gateway)

    await heading('Ajustes')
    await user.click(screen.getByRole('button', { name: 'Gerar novos códigos' }))
    await heading('Guarde seus códigos de recuperação')
    await user.click(screen.getByLabelText('Guardei os códigos num lugar seguro.'))
    await user.click(screen.getByRole('button', { name: 'Continuar' }))

    await heading('Ajustes')
    expect(router.state.location.pathname).toBe(PATHS.settings)
  })

  it('sair de todos os aparelhos volta para Entrar com aviso', async () => {
    const gateway = new FakeAuthGateway()
    gateway.addUser()
    gateway.current = { email: 'ana@exemplo.test', level: 'aal2' }
    const { user } = renderApp(PATHS.settings, gateway)

    await heading('Ajustes')
    await user.click(screen.getByRole('button', { name: 'Sair de todos os aparelhos' }))

    await heading('Entrar')
    await waitFor(() => {
      expect(screen.getByText(/todos os aparelhos/)).toBeInTheDocument()
    })
  })

  it('sair de todos sem a confirmação do servidor: avisa e continua dentro (falha X1)', async () => {
    const gateway = new FakeAuthGateway()
    gateway.addUser()
    gateway.current = { email: 'ana@exemplo.test', level: 'aal2' }
    gateway.failGlobalSignOut = true
    const { user } = renderApp(PATHS.settings, gateway)

    await heading('Ajustes')
    await user.click(screen.getByRole('button', { name: 'Sair de todos os aparelhos' }))
    expect(await screen.findByText(/os outros aparelhos continuam conectados/)).toBeInTheDocument()
    expect(gateway.current).not.toBeNull()

    gateway.failGlobalSignOut = false
    await user.click(screen.getByRole('button', { name: 'Sair de todos os aparelhos' }))
    await heading('Entrar')
    expect(gateway.signOuts).toEqual(['global'])
  })

  it('e-mail errado descoberto depois do código: volta para o campo do e-mail (falha X3)', async () => {
    const gateway = new FakeAuthGateway()
    gateway.addUser()
    gateway.current = { email: 'ana@exemplo.test', level: 'aal2' }
    gateway.requireReauthOnDelete = true
    const { user } = renderApp(PATHS.settings, gateway)

    await heading('Ajustes')
    const label = 'Digite o e-mail da conta para confirmar'
    await user.type(screen.getByLabelText(label), 'anna@exemplo.test')
    await user.click(screen.getByRole('button', { name: 'Excluir minha conta' }))
    await user.type(await screen.findByLabelText('Código do app autenticador'), VALID_TOTP)
    await user.click(screen.getByRole('button', { name: 'Confirmar e excluir' }))

    expect(await screen.findByText('O e-mail digitado não é o desta conta.')).toBeInTheDocument()
    const field = screen.getByLabelText(label)
    expect(field).toHaveValue('anna@exemplo.test')
    expect(gateway.users.has('ana@exemplo.test')).toBe(true)
    await user.clear(field)
    await user.type(field, 'ana@exemplo.test')
    await user.click(screen.getByRole('button', { name: 'Excluir minha conta' }))
    await heading('Entrar')
    expect(gateway.users.has('ana@exemplo.test')).toBe(false)
  })

  it('crédito Koraki: "Feito por" e o logo num link só', async () => {
    const gateway = new FakeAuthGateway()
    gateway.addUser()
    gateway.current = { email: 'ana@exemplo.test', level: 'aal2' }
    renderApp(PATHS.settings, gateway)

    const link = await screen.findByRole('link', { name: 'Feito por Koraki' })
    expect(link).toHaveAttribute('href', 'https://korakitech.com')
    expect(link).toHaveAttribute('target', '_blank')
    expect(link).toHaveAttribute('rel', 'noopener')
  })
})
