/**
 * Conector (fatia 19, ADR 0030; Muse no ADR 0031): o pedido sobrevive ao login
 * e ao 2FA, a concessão vem sempre antes do código, o toque duplo não aprova
 * duas vezes, domínio estranho é bloqueado, a tela diz qual app e qual empresa
 * recebem os dados, e cortar em Ajustes corta nos dois lados.
 */
import { screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { PATHS } from '@financas/app-data/auth/domain/authStep.ts'
import { connectFail, connectOk } from '@financas/app-data/connect/data/connectGateway.ts'
import {
  CONSENT_STORAGE_KEY,
  CONSENT_TTL_MS,
  readPendingConsent,
} from '../features/connect/pendingConsent.ts'
import type { TrustedApp } from '@financas/app-data/connect/domain/consent.ts'
import { FALLBACK_DELAY_MS } from '../features/connect/ui/ConsentPage.tsx'
import {
  CLAUDE_NOTICE,
  CONNECTED_APPS_TEXTS,
  CONSENT_SCOPE,
  CONSENT_TEXTS,
} from '@financas/app-data/connect/texts.ts'
import {
  FakeAuthGateway,
  PASSWORD,
  VALID_TOTP,
} from '@financas/app-data/testing/fakeAuthGateway.ts'
import {
  AUTH_ID,
  CLAUDE_CLIENT,
  CLAUDE_REDIRECT,
  FakeConnectGateway,
  MUSE_CLIENT,
  MUSE_REDIRECT,
} from '@financas/app-data/testing/fakeConnectGateway.ts'
import { FakeLedgerGateway } from '@financas/app-data/testing/fakeLedgerGateway.ts'
import { renderApp, renderSignedIn } from '../test/renderApp.tsx'

function pending(at = Date.now()) {
  window.sessionStorage.setItem(CONSENT_STORAGE_KEY, JSON.stringify({ id: AUTH_ID, at }))
}

const CLAUDE: TrustedApp = { name: 'Claude', company: 'Anthropic' }
const MUSE: TrustedApp = { name: 'Muse', company: 'Meta' }

const heading = (name: string | RegExp) => screen.findByRole('heading', { level: 1, name })

afterEach(() => {
  window.sessionStorage.clear()
  vi.useRealTimers()
})

describe('aprovar o conector do Claude', () => {
  it('deslogado: login → 2FA → volta à aprovação; concessão antes do approve', async () => {
    pending()
    const auth = new FakeAuthGateway()
    auth.addUser()
    const connect = new FakeConnectGateway()
    const { user, router } = renderApp(PATHS.oauthConsent, auth, new FakeLedgerGateway(), connect)

    await heading('Entrar')
    expect(screen.getByText(CLAUDE_NOTICE.signIn)).toBeInTheDocument()
    await user.type(screen.getByLabelText('E-mail'), 'ana@exemplo.test')
    await user.type(screen.getByLabelText('Senha'), PASSWORD)
    await user.click(screen.getByRole('button', { name: 'Entrar' }))

    await heading('Código do 2FA')
    expect(screen.getByText(CLAUDE_NOTICE.mfa)).toBeInTheDocument()
    await user.type(screen.getByLabelText('Código do app autenticador'), VALID_TOTP)
    await user.click(screen.getByRole('button', { name: 'Confirmar' }))

    const title = await heading(CONSENT_TEXTS.askTitle(CLAUDE))
    expect(router.state.location.pathname).toBe(PATHS.oauthConsent)
    expect(document.activeElement).toBe(title)
    expect(screen.getByText('claude.ai')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Não pode' })).toBeInTheDocument()
    // Acabou de passar pelo 2FA: não pede o código de novo.
    expect(screen.queryByLabelText('Código do app autenticador')).toBeNull()

    await user.click(screen.getByRole('button', { name: CONSENT_TEXTS.approve }))
    await heading(CONSENT_TEXTS.doneTitle)
    expect(connect.calls).toEqual([
      `get:${AUTH_ID}`,
      `grant:${CLAUDE_CLIENT}`,
      `approve:${AUTH_ID}`,
    ])
    expect(connect.notified).toEqual([CLAUDE_CLIENT])
    expect(connect.left).toEqual([`${CLAUDE_REDIRECT}?code=codigo-novo&state=s1`])
    expect(readPendingConsent()).toEqual({ state: 'none' })
  })

  it('toque duplo em Aprovar: uma concessão e uma aprovação só', async () => {
    pending()
    const connect = new FakeConnectGateway()
    let release: () => void = () => undefined
    connect.holdGrant = new Promise<void>((resolve) => {
      release = resolve
    })
    const { user } = renderSignedIn(PATHS.oauthConsent, new FakeLedgerGateway(), connect)
    const approve = await screen.findByRole('button', { name: CONSENT_TEXTS.approve })
    await user.dblClick(approve)
    expect(screen.getByRole('button', { name: CONSENT_TEXTS.approving })).toBeDisabled()
    expect(screen.getByRole('button', { name: CONSENT_TEXTS.deny })).toBeDisabled()
    release()
    await heading(CONSENT_TEXTS.doneTitle)
    expect(connect.calls.filter((c) => c.startsWith('grant'))).toHaveLength(1)
    expect(connect.calls.filter((c) => c.startsWith('approve'))).toHaveLength(1)
  })

  it('2FA antigo: pede o código antes de conceder', async () => {
    pending()
    const connect = new FakeConnectGateway()
    connect.fresh = false
    const { user, gateway } = renderSignedIn(PATHS.oauthConsent, new FakeLedgerGateway(), connect)
    const field = await screen.findByLabelText('Código do app autenticador')
    // Confirmar o código renova o 2FA da sessão, como no Auth.
    const verify = gateway.verifyTotp
    gateway.verifyTotp = async (code) => {
      const result = await verify(code)
      if (result.ok) connect.fresh = true
      return result
    }
    await user.type(field, VALID_TOTP)
    await user.click(screen.getByRole('button', { name: CONSENT_TEXTS.approve }))
    await heading(CONSENT_TEXTS.doneTitle)
    expect(connect.grants.has(CLAUDE_CLIENT)).toBe(true)
  })

  it('o banco pede TOTP recente (relógio adiantado): abre o campo, sem erro', async () => {
    pending()
    const connect = new FakeConnectGateway()
    connect.failNext.grant = 'reauth_required'
    const { user } = renderSignedIn(PATHS.oauthConsent, new FakeLedgerGateway(), connect)
    await user.click(await screen.findByRole('button', { name: CONSENT_TEXTS.approve }))
    expect(await screen.findByLabelText('Código do app autenticador')).toBeInTheDocument()
    expect(connect.calls.some((c) => c.startsWith('approve'))).toBe(false)
  })

  it('negar devolve ao Claude com access_denied, sem conceder', async () => {
    pending()
    const connect = new FakeConnectGateway()
    const { user } = renderSignedIn(PATHS.oauthConsent, new FakeLedgerGateway(), connect)
    await user.click(await screen.findByRole('button', { name: CONSENT_TEXTS.deny }))
    await heading(CONSENT_TEXTS.deniedTitle)
    expect(connect.grants.size).toBe(0)
    expect(connect.left).toEqual([`${CLAUDE_REDIRECT}?error=access_denied&state=s1`])
  })

  it('domínio que não é do Claude: bloqueio, e o Negar não leva para lá', async () => {
    pending()
    const connect = new FakeConnectGateway()
    connect.request = connectOk({
      kind: 'consent',
      clientId: CLAUDE_CLIENT,
      redirectUri: 'https://golpe.test/callback',
    })
    const { user } = renderSignedIn(PATHS.oauthConsent, new FakeLedgerGateway(), connect)
    await heading(CONSENT_TEXTS.blockedTitle)
    expect(screen.getByRole('alert')).toHaveTextContent('golpe.test')
    expect(screen.queryByRole('button', { name: CONSENT_TEXTS.approve })).toBeNull()
    await user.click(screen.getByRole('button', { name: CONSENT_TEXTS.deny }))
    await heading(CONSENT_TEXTS.blockedDeniedTitle)
    expect(connect.calls).toContain(`deny:${AUTH_ID}`)
    expect(connect.left).toEqual([])
    expect(connect.grants.size).toBe(0)
  })

  it('pedido vencido no Auth: "venceu" e o pedido guardado sai', async () => {
    pending()
    const connect = new FakeConnectGateway()
    connect.request = connectFail('expired')
    renderSignedIn(PATHS.oauthConsent, new FakeLedgerGateway(), connect)
    await heading(CONSENT_TEXTS.expiredTitle)
    expect(readPendingConsent()).toEqual({ state: 'none' })
  })

  it('venceu entre carregar e aprovar: desfaz a concessão', async () => {
    pending()
    const connect = new FakeConnectGateway()
    connect.failNext.approve = 'expired'
    const { user } = renderSignedIn(PATHS.oauthConsent, new FakeLedgerGateway(), connect)
    await user.click(await screen.findByRole('button', { name: CONSENT_TEXTS.approve }))
    await heading(CONSENT_TEXTS.expiredTitle)
    expect(connect.calls).toContain(`revoke:${CLAUDE_CLIENT}`)
    expect(connect.grants.size).toBe(0)
  })

  it('rede caiu ao aprovar: o cartão fica e a nova tentativa não concede de novo', async () => {
    pending()
    const connect = new FakeConnectGateway()
    connect.failNext.approve = 'network'
    const { user } = renderSignedIn(PATHS.oauthConsent, new FakeLedgerGateway(), connect)
    await user.click(await screen.findByRole('button', { name: CONSENT_TEXTS.approve }))
    expect(await screen.findByRole('alert')).toHaveTextContent('toque em Aprovar de novo')
    await user.click(screen.getByRole('button', { name: CONSENT_TEXTS.approve }))
    await heading(CONSENT_TEXTS.doneTitle)
    expect(connect.calls.filter((c) => c.startsWith('grant'))).toHaveLength(1)
  })

  it('pedido guardado há mais de 10 minutos: avisa no login que venceu', async () => {
    pending(Date.now() - CONSENT_TTL_MS - 1)
    renderApp(PATHS.signIn)
    await heading('Entrar')
    expect(screen.getByText(CLAUDE_NOTICE.expired)).toBeInTheDocument()
  })

  it('sem pedido: explica e aponta Apps conectados', async () => {
    renderSignedIn(PATHS.oauthConsent)
    await heading(CONSENT_TEXTS.noneTitle)
    expect(screen.getByRole('link', { name: CONSENT_TEXTS.noneAction })).toHaveAttribute(
      'href',
      `${PATHS.settings}#apps-conectados`,
    )
  })
})

describe('aprovar o Muse, da Meta', () => {
  function museGateway(): FakeConnectGateway {
    const connect = new FakeConnectGateway()
    connect.request = connectOk({
      kind: 'consent',
      clientId: MUSE_CLIENT,
      redirectUri: MUSE_REDIRECT,
    })
    connect.redirect = MUSE_REDIRECT
    connect.client = MUSE_CLIENT
    return connect
  }

  it('a tela diz que os dados vão para a Meta, e volta para o Muse', async () => {
    pending()
    const connect = museGateway()
    const { user } = renderSignedIn(PATHS.oauthConsent, new FakeLedgerGateway(), connect)
    await heading(CONSENT_TEXTS.askTitle(MUSE))
    expect(screen.getByText('agent.meta.ai')).toBeInTheDocument()
    expect(screen.getByText(CONSENT_SCOPE.whereDataGoes(MUSE))).toBeInTheDocument()
    expect(screen.queryByText(/Anthropic/)).toBeNull()

    await user.click(screen.getByRole('button', { name: CONSENT_TEXTS.approve }))
    await heading(CONSENT_TEXTS.doneTitle)
    expect(screen.getByText(CONSENT_TEXTS.done(MUSE))).toBeInTheDocument()
    expect(connect.calls).toEqual([`get:${AUTH_ID}`, `grant:${MUSE_CLIENT}`, `approve:${AUTH_ID}`])
    expect(connect.notified).toEqual([MUSE_CLIENT])
    expect(connect.left).toEqual([`${MUSE_REDIRECT}?code=codigo-novo&state=s1`])
  })

  it('o código voltaria para outro app que não o da tela: bloqueia e desfaz', async () => {
    pending()
    const connect = museGateway()
    connect.redirect = CLAUDE_REDIRECT
    const { user } = renderSignedIn(PATHS.oauthConsent, new FakeLedgerGateway(), connect)
    await user.click(await screen.findByRole('button', { name: CONSENT_TEXTS.approve }))
    await heading(CONSENT_TEXTS.blockedTitle)
    expect(connect.calls).toContain(`revoke:${MUSE_CLIENT}`)
    expect(connect.left).toEqual([])
  })

  it('domínio parecido com o da Meta: bloqueio', async () => {
    pending()
    const connect = new FakeConnectGateway()
    connect.request = connectOk({
      kind: 'consent',
      clientId: MUSE_CLIENT,
      redirectUri: 'https://agent.meta.ai.golpe.test/api/hatch/oauth/callback',
    })
    renderSignedIn(PATHS.oauthConsent, new FakeLedgerGateway(), connect)
    await heading(CONSENT_TEXTS.blockedTitle)
    expect(screen.queryByRole('button', { name: CONSENT_TEXTS.approve })).toBeNull()
  })
})

describe('o Auth aprovou sozinho (consentimento lembrado)', () => {
  const ready = `${CLAUDE_REDIRECT}?code=codigo-lembrado&state=s9`

  it('com concessão ativa: volta direto para o Claude', async () => {
    pending()
    const connect = new FakeConnectGateway()
    connect.request = connectOk({
      kind: 'ready',
      redirectUrl: ready,
      clientId: CLAUDE_CLIENT,
      hasGrant: true,
    })
    renderSignedIn(PATHS.oauthConsent, new FakeLedgerGateway(), connect)
    await heading(CONSENT_TEXTS.alreadyTitle)
    expect(connect.left).toEqual([ready])
    expect(connect.calls.some((c) => c.startsWith('grant'))).toBe(false)
  })

  it('sem concessão: mostra o cartão e concede antes de entregar o código', async () => {
    pending()
    const connect = new FakeConnectGateway()
    connect.request = connectOk({
      kind: 'ready',
      redirectUrl: ready,
      clientId: CLAUDE_CLIENT,
      hasGrant: false,
    })
    const { user } = renderSignedIn(PATHS.oauthConsent, new FakeLedgerGateway(), connect)
    await heading(CONSENT_TEXTS.askTitle(CLAUDE))
    expect(screen.getByText(CONSENT_TEXTS.askAgain(CLAUDE))).toBeInTheDocument()
    expect(connect.left).toEqual([])
    await user.click(screen.getByRole('button', { name: CONSENT_TEXTS.approve }))
    await heading(CONSENT_TEXTS.doneTitle)
    expect(connect.calls).toEqual([`get:${AUTH_ID}`, `grant:${CLAUDE_CLIENT}`])
    expect(connect.left).toEqual([ready])
  })

  it('sem concessão e a pessoa nega: esquece no Auth e o código não chega ao Claude', async () => {
    pending()
    const connect = new FakeConnectGateway()
    connect.consents.add(CLAUDE_CLIENT)
    connect.request = connectOk({
      kind: 'ready',
      redirectUrl: ready,
      clientId: CLAUDE_CLIENT,
      hasGrant: false,
    })
    const { user } = renderSignedIn(PATHS.oauthConsent, new FakeLedgerGateway(), connect)
    await user.click(await screen.findByRole('button', { name: CONSENT_TEXTS.deny }))
    await heading(CONSENT_TEXTS.deniedTitle)
    expect(connect.consents.has(CLAUDE_CLIENT)).toBe(false)
    expect(connect.left).toEqual([`${CLAUDE_REDIRECT}?error=access_denied&state=s9`])
    expect(connect.left[0]).not.toContain('codigo-lembrado')
  })

  it('o botão "Voltar para o Claude" aparece depois de 3 s', async () => {
    pending()
    const connect = new FakeConnectGateway()
    connect.request = connectOk({
      kind: 'ready',
      redirectUrl: ready,
      clientId: CLAUDE_CLIENT,
      hasGrant: true,
    })
    renderSignedIn(PATHS.oauthConsent, new FakeLedgerGateway(), connect)
    await heading(CONSENT_TEXTS.alreadyTitle)
    expect(screen.queryByRole('link', { name: CONSENT_TEXTS.backTo(CLAUDE) })).toBeNull()
    expect(
      await screen.findByRole(
        'link',
        { name: CONSENT_TEXTS.backTo(CLAUDE) },
        { timeout: FALLBACK_DELAY_MS + 1000 },
      ),
    ).toHaveAttribute('href', ready)
  })
})

describe('Ajustes › Apps conectados', () => {
  async function section() {
    return within(await screen.findByRole('region', { name: CONNECTED_APPS_TEXTS.title }))
  }

  it('vazio: passo a passo e o endereço do conector', async () => {
    const connect = new FakeConnectGateway()
    renderSignedIn(PATHS.settings, new FakeLedgerGateway(), connect)
    const box = await section()
    expect(await box.findByText(CONNECTED_APPS_TEXTS.empty)).toBeInTheDocument()
    expect(box.getByText(connect.connectorUrl)).toBeInTheDocument()
    expect(box.getByRole('button', { name: CONNECTED_APPS_TEXTS.copyAddress })).toBeInTheDocument()
  })

  it('cortar: concessão no banco primeiro, depois o consentimento no Auth', async () => {
    const connect = new FakeConnectGateway()
    connect.grants.set(CLAUDE_CLIENT, '2026-12-15T12:00:00Z')
    connect.consents.add(CLAUDE_CLIENT)
    const { user } = renderSignedIn(PATHS.settings, new FakeLedgerGateway(), connect)
    const box = await section()
    await user.click(await box.findByRole('button', { name: CONNECTED_APPS_TEXTS.cut }))
    expect(box.getByText(CONNECTED_APPS_TEXTS.confirmCut('Claude'))).toBeInTheDocument()
    await user.click(box.getByRole('button', { name: CONNECTED_APPS_TEXTS.confirm }))
    expect(await box.findByText(CONNECTED_APPS_TEXTS.cutDone('Claude'))).toBeInTheDocument()
    expect(connect.calls).toEqual([`revoke:${CLAUDE_CLIENT}`, `forget:${CLAUDE_CLIENT}`])
    expect(connect.consents.size).toBe(0)
    expect(await box.findByText(CONNECTED_APPS_TEXTS.empty)).toBeInTheDocument()
  })

  it('cortar: o foco vai para a pergunta e o Cancelar devolve ao botão', async () => {
    const connect = new FakeConnectGateway()
    connect.grants.set(CLAUDE_CLIENT, '2026-12-15T12:00:00Z')
    const { user } = renderSignedIn(PATHS.settings, new FakeLedgerGateway(), connect)
    const box = await section()
    await user.click(await box.findByRole('button', { name: CONNECTED_APPS_TEXTS.cut }))
    expect(box.getByText(CONNECTED_APPS_TEXTS.confirmCut('Claude'))).toHaveFocus()
    await user.click(box.getByRole('button', { name: CONNECTED_APPS_TEXTS.cancel }))
    expect(box.getByRole('button', { name: CONNECTED_APPS_TEXTS.cut })).toHaveFocus()
    expect(connect.calls).toEqual([])
  })

  it('corte pela metade: avisa e o Terminar refaz só o lado do Auth', async () => {
    const connect = new FakeConnectGateway()
    connect.grants.set(CLAUDE_CLIENT, '2026-12-15T12:00:00Z')
    connect.consents.add(CLAUDE_CLIENT)
    connect.failNext.forget = 'network'
    const { user } = renderSignedIn(PATHS.settings, new FakeLedgerGateway(), connect)
    const box = await section()
    await user.click(await box.findByRole('button', { name: CONNECTED_APPS_TEXTS.cut }))
    await user.click(box.getByRole('button', { name: CONNECTED_APPS_TEXTS.confirm }))
    expect(await box.findByText(CONNECTED_APPS_TEXTS.cutHalf)).toBeInTheDocument()
    expect(connect.grants.size).toBe(0)
    await user.click(box.getByRole('button', { name: CONNECTED_APPS_TEXTS.finish }))
    expect(await box.findByText(CONNECTED_APPS_TEXTS.cutDone('Claude'))).toBeInTheDocument()
    expect(connect.calls.filter((c) => c.startsWith('revoke'))).toHaveLength(1)
    expect(connect.consents.size).toBe(0)
  })
})
