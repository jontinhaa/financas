import { useCallback, useEffect, useRef, useState } from 'react'

import { Alert } from '../../components/ui/alert.tsx'
import { Button } from '../../components/ui/button.tsx'
import { formatDateTime } from '@financas/app-data/lib/format.ts'
import { useLoad } from '@financas/app-data/lib/useLoad.ts'
import { CopyButton } from '../auth/ui/CopyButton.tsx'
import type { Connection } from '@financas/app-data/connect/data/connectGateway.ts'
import { useConnectGateway } from '@financas/app-data/connect/session/connectContext.ts'
import { CONNECTED_APPS_TEXTS as T } from '@financas/app-data/connect/texts.ts'
import { SettingsItem, SettingsSection } from './SettingsSection.tsx'

type Notice =
  | { kind: 'done'; name: string }
  /** O corte no banco valeu, mas o consentimento no Auth ficou: falta terminar. */
  | { kind: 'half'; clientId: string; name: string }
  | { kind: 'error' }

/**
 * Ajustes › Apps conectados (fatia 19, ADR 0030; Muse no ADR 0031). A lista vem da nossa
 * concessão (mcp_grants_list), que é o que de fato abre os dados; o Auth só dá
 * o nome. "Cortar" corta a concessão primeiro (vale na hora) e depois esquece
 * o consentimento no Auth, senão ele aprovaria sozinho a próxima conexão.
 */
export function ConnectedAppsSection() {
  const connect = useConnectGateway()
  const load = useCallback(() => connect.listConnections(), [connect])
  const { result, reload } = useLoad('apps-conectados', load)
  const [confirming, setConfirming] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<Notice | null>(null)
  // Foco: abrir a confirmação leva à pergunta; Cancelar volta ao botão.
  const questionRef = useRef<HTMLParagraphElement>(null)
  const cutButtons = useRef(new Map<string, HTMLButtonElement>())
  const returnFocusTo = useRef<string | null>(null)

  useEffect(() => {
    if (confirming !== null) {
      questionRef.current?.focus()
    } else if (returnFocusTo.current !== null) {
      cutButtons.current.get(returnFocusTo.current)?.focus()
      returnFocusTo.current = null
    }
  }, [confirming])

  async function cut(connection: Connection) {
    if (busy) return
    setBusy(true)
    setNotice(null)
    const revoked = await connect.revoke(connection.clientId)
    if (!revoked.ok) {
      setBusy(false)
      setNotice({ kind: 'error' })
      return
    }
    const forgot = await connect.forgetConsent(connection.clientId)
    setBusy(false)
    setConfirming(null)
    setNotice(
      forgot.ok
        ? { kind: 'done', name: nameOf(connection) }
        : { kind: 'half', clientId: connection.clientId, name: nameOf(connection) },
    )
    reload()
  }

  async function finish(clientId: string, name: string) {
    if (busy) return
    setBusy(true)
    const forgot = await connect.forgetConsent(clientId)
    setBusy(false)
    setNotice(forgot.ok ? { kind: 'done', name } : { kind: 'half', clientId, name })
  }

  return (
    <SettingsSection id="apps-conectados" title={T.title} description={T.description}>
      {/* Montada desde o início: o resultado do corte é anunciado. */}
      <div aria-live="polite">
        {notice?.kind === 'done' && <Alert>{T.cutDone(notice.name)}</Alert>}
        {notice?.kind === 'half' && (
          <Alert variant="warning">
            <p>{T.cutHalf}</p>
            <Button
              className="mt-3"
              variant="outline"
              size="sm"
              disabled={busy}
              onClick={() => {
                void finish(notice.clientId, notice.name)
              }}
            >
              {busy ? T.finishing : T.finish}
            </Button>
          </Alert>
        )}
        {notice?.kind === 'error' && <Alert variant="destructive">{T.cutError}</Alert>}
      </div>

      {result === null ? (
        <p role="status" className="text-sm text-muted-foreground">
          {T.loading}
        </p>
      ) : !result.ok ? (
        <div className="flex flex-col gap-3">
          <p role="alert" className="text-sm text-destructive">
            {T.loadError}
          </p>
          <div>
            <Button variant="outline" onClick={reload}>
              {T.retry}
            </Button>
          </div>
        </div>
      ) : result.value.length === 0 ? (
        <div className="flex flex-col gap-3 text-sm">
          <p>{T.empty}</p>
          <ol className="list-decimal space-y-1 pl-5">
            {T.steps.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
          <p>
            <a
              href={T.guideUrl}
              target="_blank"
              rel="noopener"
              className="inline-flex min-h-11 items-center text-link underline underline-offset-4"
            >
              {T.guide}
            </a>
          </p>
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          <ul className="flex flex-col gap-4">
            {result.value.map((connection) => (
              <li key={connection.clientId} className="flex flex-col gap-3">
                <div>
                  <p className="font-medium">{nameOf(connection)}</p>
                  <p className="text-sm text-muted-foreground">
                    {T.connectedAt(formatDateTime(connection.approvedAt))}
                  </p>
                </div>
                {confirming === connection.clientId ? (
                  <div className="flex flex-col gap-3">
                    <p ref={questionRef} tabIndex={-1} className="text-sm focus:outline-none">
                      {T.confirmCut(nameOf(connection))}
                    </p>
                    <div className="flex flex-wrap gap-3">
                      <Button
                        variant="destructive"
                        disabled={busy}
                        onClick={() => {
                          void cut(connection)
                        }}
                      >
                        {busy ? T.cutting : T.confirm}
                      </Button>
                      <Button
                        variant="outline"
                        disabled={busy}
                        onClick={() => {
                          returnFocusTo.current = connection.clientId
                          setConfirming(null)
                        }}
                      >
                        {T.cancel}
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div>
                    <Button
                      ref={(el) => {
                        if (el === null) cutButtons.current.delete(connection.clientId)
                        else cutButtons.current.set(connection.clientId, el)
                      }}
                      variant="outline"
                      onClick={() => {
                        setConfirming(connection.clientId)
                        setNotice(null)
                      }}
                    >
                      {T.cut}
                    </Button>
                  </div>
                )}
              </li>
            ))}
          </ul>
          <p className="text-sm text-muted-foreground">{T.signOutNote}</p>
        </div>
      )}

      <SettingsItem title={T.addressTitle}>
        <code className="break-all rounded-md bg-muted px-2 py-1 text-sm">
          {connect.connectorUrl}
        </code>
        <div>
          <CopyButton text={connect.connectorUrl} label={T.copyAddress} />
        </div>
        <p className="text-sm text-muted-foreground">{T.localNote}</p>
      </SettingsItem>
    </SettingsSection>
  )
}

function nameOf(connection: Connection): string {
  return connection.name ?? T.fallbackName
}
