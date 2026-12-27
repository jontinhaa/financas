import { useCallback, useState } from 'react'

import { Button } from '../../components/ui/button.tsx'
import { readTelegramBotUsername } from '../../lib/env.ts'
import { formatDateTime } from '@financas/app-data/lib/format.ts'
import { useLoad } from '@financas/app-data/lib/useLoad.ts'
import { CopyButton } from '../auth/ui/CopyButton.tsx'
import {
  LEDGER_ERROR_MESSAGES,
  type LedgerErrorCode,
} from '@financas/app-data/ledger/domain/errors.ts'
import { useLedgerGateway } from '@financas/app-data/ledger/session/useLedger.ts'
import { QuietHoursForm } from './QuietHoursForm.tsx'
import { SettingsSection } from './SettingsSection.tsx'

/**
 * Vínculo com o bot do Telegram (ADR 0018). O app gera um link de uso único
 * (t.me/<bot>?start=<token>, 10 minutos); a pessoa abre no Telegram e toca em
 * Iniciar. O token só existe aqui, na memória da tela: o banco guarda o hash.
 */
export function TelegramSection({
  botUsername = readTelegramBotUsername(),
}: {
  botUsername?: string | null
}) {
  const gateway = useLedgerGateway()
  const load = useCallback(() => gateway.getTelegramLink(), [gateway])
  const { result, reload } = useLoad('telegram', load)
  const [token, setToken] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [confirmUnlink, setConfirmUnlink] = useState(false)
  const [error, setError] = useState<LedgerErrorCode | null>(null)

  const link =
    token === null || botUsername === null ? null : `https://t.me/${botUsername}?start=${token}`

  // Um link novo substitui o anterior: o banco guarda só o último código.
  function generate() {
    setBusy(true)
    setError(null)
    void gateway.createTelegramLinkToken().then((outcome) => {
      setBusy(false)
      if (outcome.ok) setToken(outcome.value)
      else setError(outcome.error)
    })
  }

  return (
    <SettingsSection
      id="telegram"
      title="Telegram"
      description="Lance gastos numa frase (almoço 32 inter), confira saldo e mês e revise a fila pelo bot."
    >
      {result === null ? (
        <p role="status" className="text-sm text-muted-foreground">
          Carregando…
        </p>
      ) : !result.ok ? (
        <p role="alert" className="text-sm text-destructive">
          {LEDGER_ERROR_MESSAGES[result.error]}
        </p>
      ) : result.value.state === 'linked' ? (
        <div className="flex flex-col gap-3">
          <p className="text-sm">
            Vinculado desde {formatDateTime(result.value.linkedAt)}. Manda /ajuda no bot para ver o
            que ele faz.
          </p>
          <p className="text-sm">
            Quer mandar gasto por áudio? Ligue em{' '}
            <a
              href="#ia"
              className="inline-flex min-h-11 items-center text-link underline-offset-4 hover:underline"
            >
              Ajustes › IA
            </a>
            .
          </p>
          <QuietHoursForm
            start={result.value.quietStart}
            end={result.value.quietEnd}
            onSaved={reload}
          />
          {confirmUnlink ? (
            <div className="flex flex-col gap-3">
              <p className="text-sm">
                Desvincular? O bot para de lançar e de responder até você vincular de novo.
              </p>
              <div className="flex flex-wrap gap-3">
                <Button
                  variant="destructive"
                  disabled={busy}
                  onClick={() => {
                    setBusy(true)
                    setError(null)
                    void gateway.unlinkTelegram().then((outcome) => {
                      setBusy(false)
                      setConfirmUnlink(false)
                      // O link de antes já foi usado: ao desvincular, volta o botão de gerar.
                      setToken(null)
                      if (!outcome.ok) setError(outcome.error)
                      reload()
                    })
                  }}
                >
                  {busy ? 'Desvinculando…' : 'Desvincular'}
                </Button>
                <Button
                  variant="outline"
                  disabled={busy}
                  onClick={() => {
                    setConfirmUnlink(false)
                  }}
                >
                  Cancelar
                </Button>
              </div>
            </div>
          ) : (
            <div>
              <Button
                variant="outline"
                onClick={() => {
                  setConfirmUnlink(true)
                }}
              >
                Desvincular o Telegram
              </Button>
            </div>
          )}
        </div>
      ) : botUsername === null ? (
        <p className="text-sm text-muted-foreground">
          O bot do Telegram não está configurado nesta instância.
        </p>
      ) : link === null ? (
        <div>
          <Button disabled={busy} onClick={generate}>
            {busy ? 'Gerando o link…' : 'Vincular o Telegram'}
          </Button>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          <p className="text-sm">
            Abra o link no Telegram e toque em Iniciar. Ele vale por 10 minutos e funciona uma vez
            só. Está no computador? Copie e abra no celular. Venceu? Gere outro.
          </p>
          <div className="flex flex-wrap gap-3">
            <Button asChild>
              <a href={link} target="_blank" rel="noopener noreferrer">
                Abrir no Telegram
              </a>
            </Button>
            <CopyButton text={link} label="Copiar link" />
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                reload()
              }}
            >
              Já vinculei
            </Button>
            <Button variant="ghost" size="sm" disabled={busy} onClick={generate}>
              {busy ? 'Gerando o link…' : 'Gerar outro link'}
            </Button>
          </div>
        </div>
      )}
      {error !== null && (
        <p role="alert" className="text-sm text-destructive">
          {LEDGER_ERROR_MESSAGES[error]}
        </p>
      )}
    </SettingsSection>
  )
}
