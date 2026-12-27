/**
 * Tela de consentimento do conector (fatia 19, ADR 0030; Muse no ADR 0031).
 *
 * O Auth manda a pessoa para cá com o authorization_id (guardado no
 * sessionStorage por capturePendingConsent). Ordem ao aprovar, sempre:
 *   1. TOTP recente, se o último tiver mais de ~4,5 minutos;
 *   2. mcp_grant (a nossa concessão, que é o que abre os dados);
 *   3. approveAuthorization no Auth (pula se o Auth já aprovou sozinho);
 *   4. aviso no Telegram e volta para o app (Claude ou Muse).
 * Na ordem inversa, o app receberia um token barrado no portão e pediria
 * outra autorização em laço.
 *
 * Quem pede é mostrado pelo domínio de volta, nunca pelo nome do cliente:
 * domínio fora de claude.ai/claude.com vira bloqueio, só com Negar, e o Negar
 * não leva a pessoa para lá.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router'

import { Alert } from '../../../components/ui/alert.tsx'
import { Button } from '../../../components/ui/button.tsx'
import { PATHS } from '@financas/app-data/auth/domain/authStep.ts'
import { AUTH_ERROR_MESSAGES } from '@financas/app-data/auth/domain/errors.ts'
import { totpCodeSchema } from '@financas/app-data/auth/domain/schemas.ts'
import { useAuth } from '@financas/app-data/auth/session/useAuth.ts'
import { AuthLayout } from '../../auth/ui/AuthLayout.tsx'
import { SignOutButton } from '../../auth/ui/SignOutButton.tsx'
import { TotpCodeField } from '../../auth/ui/TotpCodeField.tsx'
import type {
  AuthorizationRequest,
  ConnectErrorCode,
  ConnectGateway,
  ConnectResult,
} from '@financas/app-data/connect/data/connectGateway.ts'
import {
  deniedRedirect,
  redirectHost,
  trustedAppFor,
  type TrustedApp,
} from '@financas/app-data/connect/domain/consent.ts'
import { forgetPendingConsent, readPendingConsent } from '../pendingConsent.ts'
import { useConnectGateway } from '@financas/app-data/connect/session/connectContext.ts'
import {
  CONSENT_SCOPE,
  CONSENT_TEXTS as T,
  consentErrorMessage,
} from '@financas/app-data/connect/texts.ts'

/** Quanto a tela espera o aviso do Telegram antes de voltar para o app. */
const NOTIFY_WAIT_MS = 1500
/** Depois disso, aparece o botão "Voltar para o app". */
export const FALLBACK_DELAY_MS = 3000

type Ask =
  | { mode: 'consent'; id: string; clientId: string; host: string; app: TrustedApp }
  /** O Auth já aprovou sozinho, mas a nossa concessão não está ativa. */
  | {
      mode: 'ready'
      id: string
      clientId: string
      host: string
      app: TrustedApp
      redirectUrl: string
    }

type View =
  | { name: 'checking' }
  | { name: 'none' }
  | { name: 'offline' }
  | { name: 'expired' }
  | { name: 'unknown_client' }
  /** `id` null: o Auth já tinha aprovado, não há o que negar lá. */
  | { name: 'blocked'; host: string; id: string | null }
  | { name: 'blocked_denied' }
  | { name: 'ask'; ask: Ask; needsCode: boolean }
  | { name: 'leaving'; kind: 'done' | 'already' | 'denied'; url: string; app: TrustedApp }

type Busy = 'approve' | 'deny' | null

/**
 * Um pedido ao Auth por authorization_id. Quando o Auth aprova sozinho, a
 * primeira leitura já emite o código e a segunda responde "não existe": o
 * efeito montado duas vezes (StrictMode) ou um remonte não pode perder a
 * primeira resposta. Falha de rede sai do cache, para o "Tentar de novo".
 */
const requests = new WeakMap<
  ConnectGateway,
  Map<string, Promise<ConnectResult<AuthorizationRequest>>>
>()

function loadOnce(
  connect: ConnectGateway,
  id: string,
): Promise<ConnectResult<AuthorizationRequest>> {
  let byId = requests.get(connect)
  if (byId === undefined) {
    byId = new Map()
    requests.set(connect, byId)
  }
  const cached = byId.get(id)
  if (cached !== undefined) return cached
  const promise = connect.getAuthorization(id).then((result) => {
    if (!result.ok && result.error === 'network') byId.delete(id)
    return result
  })
  byId.set(id, promise)
  return promise
}

function hostLabel(url: string): string {
  return redirectHost(url) ?? 'um endereço desconhecido'
}

export function ConsentPage() {
  const connect = useConnectGateway()
  const { gateway: auth } = useAuth()
  // Sem pedido guardado (ou vencido), a tela já nasce no estado final.
  const [view, setView] = useState<View>(() => {
    const pending = readPendingConsent()
    if (pending.state === 'fresh') return { name: 'checking' }
    return pending.state === 'expired' ? { name: 'expired' } : { name: 'none' }
  })
  const [busy, setBusy] = useState<Busy>(null)
  /** Trava síncrona: o estado só muda no próximo render, o toque duplo não espera. */
  const busyRef = useRef<Busy>(null)
  const [error, setError] = useState<string | null>(null)
  const [codeError, setCodeError] = useState<string | null>(null)
  /** A concessão já foi gravada nesta tela: a nova tentativa pula o mcp_grant. */
  const grantedFor = useRef<string | null>(null)
  const titleRef = useRef<HTMLHeadingElement>(null)
  const [attempt, setAttempt] = useState(0)

  const leave = useCallback(
    (kind: 'done' | 'already' | 'denied', url: string, app: TrustedApp) => {
      forgetPendingConsent()
      setView({ name: 'leaving', kind, url, app })
      connect.leaveTo(url)
    },
    [connect],
  )

  // Carrega o pedido. `attempt` refaz depois de "Tentar de novo".
  useEffect(() => {
    const pending = readPendingConsent()
    if (pending.state !== 'fresh') {
      if (pending.state === 'expired') forgetPendingConsent()
      return
    }
    let active = true
    // Função, e não a variável: o TypeScript não vê a limpeza mudar `active`.
    const stillHere = () => active
    const id = pending.id
    void (async () => {
      const result = await loadOnce(connect, id)
      if (!stillHere()) return
      if (!result.ok) {
        if (result.error === 'network') {
          setView({ name: 'offline' })
          return
        }
        forgetPendingConsent()
        setView(
          result.error === 'unknown_client' ? { name: 'unknown_client' } : { name: 'expired' },
        )
        return
      }
      const next = await viewFor(id, result.value)
      if (!stillHere()) return
      if (next.name === 'leaving') leave(next.kind, next.url, next.app)
      else {
        if (next.name !== 'ask' && next.name !== 'offline') forgetPendingConsent()
        setView(next)
      }
    })()
    return () => {
      active = false
    }

    async function viewFor(id: string, request: AuthorizationRequest): Promise<View> {
      if (request.kind === 'consent') {
        const app = trustedAppFor(request.redirectUri)
        if (app === null) {
          return { name: 'blocked', host: hostLabel(request.redirectUri), id }
        }
        return {
          name: 'ask',
          ask: {
            mode: 'consent',
            id,
            clientId: request.clientId,
            host: hostLabel(request.redirectUri),
            app,
          },
          needsCode: !(await connect.totpIsFresh()),
        }
      }
      const app = trustedAppFor(request.redirectUrl)
      if (app === null) {
        return { name: 'blocked', host: hostLabel(request.redirectUrl), id: null }
      }
      if (request.clientId === null) return { name: 'expired' }
      if (request.hasGrant) {
        return { name: 'leaving', kind: 'already', url: request.redirectUrl, app }
      }
      return {
        name: 'ask',
        ask: {
          mode: 'ready',
          id,
          clientId: request.clientId,
          host: hostLabel(request.redirectUrl),
          app,
          redirectUrl: request.redirectUrl,
        },
        needsCode: !(await connect.totpIsFresh()),
      }
    }
  }, [connect, leave, attempt])

  // Foco no título a cada estado novo (o leitor de tela lê onde está).
  useLayoutEffect(() => {
    if (view.name !== 'checking') titleRef.current?.focus()
  }, [view.name])

  function start(kind: Exclude<Busy, null>): boolean {
    if (busyRef.current !== null) return false
    busyRef.current = kind
    setBusy(kind)
    setError(null)
    setCodeError(null)
    return true
  }

  function stop() {
    busyRef.current = null
    setBusy(null)
  }

  function failInline(code: ConnectErrorCode, action: 'approve' | 'deny') {
    stop()
    if (code === 'expired') {
      forgetPendingConsent()
      setView({ name: 'expired' })
      return
    }
    if (code === 'unknown_client') {
      forgetPendingConsent()
      setView({ name: 'unknown_client' })
      return
    }
    if (code === 'reauth_required' && view.name === 'ask') {
      setView({ ...view, needsCode: true })
      setCodeError(consentErrorMessage(code, action))
      return
    }
    setError(consentErrorMessage(code, action))
  }

  async function approve(ask: Ask, needsCode: boolean, code: string | null) {
    if (!start('approve')) return
    try {
      // 1. TOTP recente.
      if (needsCode || !(await connect.totpIsFresh())) {
        const parsed = totpCodeSchema.safeParse({ code: code ?? '' })
        if (!parsed.success) {
          stop()
          if (view.name === 'ask') setView({ ...view, needsCode: true })
          setCodeError(code === null || code.trim() === '' ? T.totpHint : 'O código tem 6 números.')
          return
        }
        const verified = await auth.verifyTotp(parsed.data.code)
        if (!verified.ok) {
          stop()
          setCodeError(AUTH_ERROR_MESSAGES[verified.error])
          return
        }
      }

      // 2. A nossa concessão, antes de o app receber qualquer código.
      if (grantedFor.current !== ask.clientId) {
        const granted = await connect.grant(ask.clientId)
        if (!granted.ok) {
          failInline(granted.error, 'approve')
          return
        }
        grantedFor.current = ask.clientId
      }

      // 3. O Auth (pulado se ele já aprovou sozinho).
      let url: string
      if (ask.mode === 'ready') {
        url = ask.redirectUrl
      } else {
        const approved = await connect.approve(ask.id)
        if (!approved.ok) {
          // Vencido entre o carregar e o toque: não deixa em Ajustes uma
          // conexão sem token.
          if (approved.error === 'expired') void connect.revoke(ask.clientId)
          failInline(approved.error, 'approve')
          return
        }
        url = approved.value
      }
      // O retorno tem de ser do mesmo app que a pessoa viu na tela.
      if (trustedAppFor(url) !== ask.app) {
        void connect.revoke(ask.clientId)
        stop()
        forgetPendingConsent()
        setView({ name: 'blocked', host: hostLabel(url), id: null })
        return
      }

      // 4. Aviso no Telegram (espera um instante, não segura a volta).
      await Promise.race([
        connect.notifyConnected(ask.clientId),
        new Promise((resolve) => setTimeout(resolve, NOTIFY_WAIT_MS)),
      ])
      stop()
      leave('done', url, ask.app)
    } catch {
      failInline('unknown', 'approve')
    }
  }

  async function deny(ask: Ask) {
    if (!start('deny')) return
    try {
      if (ask.mode === 'ready') {
        // O Auth já emitiu o código: em vez de entregá-lo, esquece o
        // consentimento lá e devolve ao app a resposta de "negado".
        await connect.forgetConsent(ask.clientId)
        const url = deniedRedirect(ask.redirectUrl)
        stop()
        if (url === null) {
          forgetPendingConsent()
          setView({ name: 'blocked_denied' })
        } else leave('denied', url, ask.app)
        return
      }
      const denied = await connect.deny(ask.id)
      if (!denied.ok) {
        failInline(denied.error, 'deny')
        return
      }
      stop()
      if (trustedAppFor(denied.value) === ask.app) leave('denied', denied.value, ask.app)
      else {
        forgetPendingConsent()
        setView({ name: 'blocked_denied' })
      }
    } catch {
      failInline('unknown', 'deny')
    }
  }

  async function denyBlocked(id: string | null) {
    if (!start('deny')) return
    // Nega no Auth se ainda dá; nunca leva a pessoa ao domínio suspeito.
    if (id !== null) await connect.deny(id).catch(() => null)
    stop()
    forgetPendingConsent()
    setView({ name: 'blocked_denied' })
  }

  const live =
    busy === 'approve'
      ? T.approving
      : busy === 'deny'
        ? T.denying
        : view.name === 'checking'
          ? T.checking
          : ''

  return (
    <AuthLayout
      title={titleOf(view)}
      titleRef={titleRef}
      description={
        view.name === 'ask' ? (
          <>
            Pedido vindo de <strong className="text-foreground">{view.ask.host}</strong>.
          </>
        ) : undefined
      }
      footer={view.name === 'ask' ? <SignOutButton /> : undefined}
    >
      <p aria-live="polite" className="sr-only">
        {live}
      </p>
      <Body
        view={view}
        busy={busy}
        error={error}
        codeError={codeError}
        onRetry={() => {
          setView({ name: 'checking' })
          setAttempt((n) => n + 1)
        }}
        onApprove={(ask, needsCode, code) => void approve(ask, needsCode, code)}
        onDeny={(ask) => void deny(ask)}
        onDenyBlocked={(id) => void denyBlocked(id)}
      />
    </AuthLayout>
  )
}

function titleOf(view: View): string {
  switch (view.name) {
    case 'checking':
      return T.checkingTitle
    case 'none':
      return T.noneTitle
    case 'offline':
      return T.offlineTitle
    case 'expired':
      return T.expiredTitle
    case 'unknown_client':
      return T.unknownClientTitle
    case 'blocked':
      return T.blockedTitle
    case 'blocked_denied':
      return T.blockedDeniedTitle
    case 'ask':
      return T.askTitle(view.ask.app)
    case 'leaving':
      return view.kind === 'done'
        ? T.doneTitle
        : view.kind === 'already'
          ? T.alreadyTitle
          : T.deniedTitle
  }
}

function Body({
  view,
  busy,
  error,
  codeError,
  onRetry,
  onApprove,
  onDeny,
  onDenyBlocked,
}: {
  view: View
  busy: Busy
  error: string | null
  codeError: string | null
  onRetry: () => void
  onApprove: (ask: Ask, needsCode: boolean, code: string | null) => void
  onDeny: (ask: Ask) => void
  onDenyBlocked: (id: string | null) => void
}) {
  switch (view.name) {
    case 'checking':
      return (
        <p role="status" className="text-sm text-muted-foreground">
          {T.checking}
        </p>
      )
    case 'none':
      return (
        <>
          <p className="text-sm">{T.none}</p>
          <Button asChild variant="outline">
            <Link to={`${PATHS.settings}#apps-conectados`}>{T.noneAction}</Link>
          </Button>
        </>
      )
    case 'offline':
      return (
        <>
          <p className="text-sm">{T.offline}</p>
          <Button onClick={onRetry}>{T.retry}</Button>
        </>
      )
    case 'expired':
      return <EndWithHome text={T.expired} />
    case 'unknown_client':
      return (
        <EndWithHome text={T.unknownClient}>
          <p className="text-xs text-muted-foreground">{T.unknownClientAdmin}</p>
        </EndWithHome>
      )
    case 'blocked_denied':
      return <EndWithHome text={T.blockedDenied} />
    case 'blocked':
      return (
        <>
          <Alert variant="destructive">{T.blocked(view.host)}</Alert>
          <Button
            size="lg"
            variant="outline"
            className="w-full"
            disabled={busy !== null}
            onClick={() => {
              onDenyBlocked(view.id)
            }}
          >
            {busy === 'deny' ? T.denying : T.deny}
          </Button>
        </>
      )
    case 'leaving':
      return <Leaving kind={view.kind} url={view.url} app={view.app} />
    case 'ask':
      return (
        <form
          noValidate
          className="flex flex-col gap-5"
          onSubmit={(e) => {
            e.preventDefault()
            const code = new FormData(e.currentTarget).get('code')
            onApprove(view.ask, view.needsCode, typeof code === 'string' ? code : null)
          }}
        >
          {view.ask.mode === 'ready' && <p className="text-sm">{T.askAgain(view.ask.app)}</p>}
          <ScopeBlock title={T.canSeeTitle} items={CONSENT_SCOPE.canSee} />
          <ScopeBlock
            title={T.canDoTitle}
            items={[...CONSENT_SCOPE.canDo, CONSENT_SCOPE.askFirst(view.ask.app)]}
          />
          <ScopeBlock title={T.cannotTitle} items={CONSENT_SCOPE.cannot} />
          <ScopeBlock title={T.whereTitle} text={CONSENT_SCOPE.whereDataGoes(view.ask.app)} />
          <ScopeBlock title={T.validTitle} text={CONSENT_SCOPE.validUntil} />
          {view.needsCode && (
            <div className="flex flex-col gap-3">
              <p className="text-sm">{T.totpHint}</p>
              <TotpCodeField error={codeError ?? undefined} />
            </div>
          )}
          {error !== null && <Alert variant="destructive">{error}</Alert>}
          <div className="grid grid-cols-2 gap-3">
            <Button
              type="button"
              size="lg"
              variant="outline"
              className="w-full px-4"
              disabled={busy !== null}
              onClick={() => {
                onDeny(view.ask)
              }}
            >
              {busy === 'deny' ? T.denying : T.deny}
            </Button>
            <Button type="submit" size="lg" className="w-full px-4" disabled={busy !== null}>
              {busy === 'approve' ? T.approving : T.approve}
            </Button>
          </div>
        </form>
      )
  }
}

function ScopeBlock({
  title,
  items,
  text,
}: {
  title: string
  items?: readonly string[]
  text?: string
}) {
  return (
    <section className="flex flex-col gap-1.5">
      <h2 className="text-sm font-semibold">{title}</h2>
      {items !== undefined && (
        <ul className="list-disc space-y-1 pl-5 text-sm">
          {items.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      )}
      {text !== undefined && <p className="text-sm">{text}</p>}
    </section>
  )
}

function EndWithHome({ text, children }: { text: string; children?: ReactNode }) {
  return (
    <>
      <p className="text-sm">{text}</p>
      {children}
      <Button asChild variant="outline">
        <Link to={PATHS.home}>{T.goHome}</Link>
      </Button>
    </>
  )
}

/** "Voltando para o app…" e, depois de 3 s, o botão de reserva. */
function Leaving({
  kind,
  url,
  app,
}: {
  kind: 'done' | 'already' | 'denied'
  url: string
  app: TrustedApp
}) {
  const [showFallback, setShowFallback] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => {
      setShowFallback(true)
    }, FALLBACK_DELAY_MS)
    return () => {
      clearTimeout(timer)
    }
  }, [])
  const text = kind === 'done' ? T.done(app) : kind === 'already' ? T.already(app) : T.denied(app)
  return (
    <>
      <p role="status" className="text-sm">
        {text}
      </p>
      {showFallback && (
        <>
          <p className="text-sm text-muted-foreground">{T.fallbackHint}</p>
          <Button asChild size="lg" className="w-full">
            <a href={url} rel="noreferrer">
              {T.backTo(app)}
            </a>
          </Button>
        </>
      )}
    </>
  )
}
