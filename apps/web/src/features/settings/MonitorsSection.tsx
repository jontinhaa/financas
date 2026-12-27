import { MONITOR_KEYS, PERSONAS } from '@financas/core'
import { useCallback, useState } from 'react'
import { Link } from 'react-router'

import { Checkbox } from '../../components/ui/checkbox.tsx'
import { Label } from '../../components/ui/label.tsx'
import { useLoad } from '@financas/app-data/lib/useLoad.ts'
import { PATHS } from '@financas/app-data/auth/domain/authStep.ts'
import {
  LEDGER_ERROR_MESSAGES,
  type LedgerErrorCode,
} from '@financas/app-data/ledger/domain/errors.ts'
import { useLedgerGateway } from '@financas/app-data/ledger/session/useLedger.ts'
import { SettingsSection } from './SettingsSection.tsx'

/**
 * Liga e desliga cada vigia (ADR 0009) e escolhe se o aviso também vai ao
 * Telegram (fatia 7b). Todo aviso chega na tela de avisos; o Telegram é a mais.
 */
export function MonitorsSection() {
  const gateway = useLedgerGateway()
  const load = useCallback(async () => {
    const [monitors, telegram] = await Promise.all([
      gateway.listMonitors(),
      gateway.getTelegramLink(),
    ])
    if (!monitors.ok) return monitors
    // Sem saber do Telegram, a caixa fica desabilitada: os vigias continuam valendo.
    const linked = telegram.ok && telegram.value.state === 'linked'
    return { ok: true as const, value: { monitors: monitors.value, linked } }
  }, [gateway])
  const { result, reload } = useLoad('monitors', load)
  const [pending, setPending] = useState<string | null>(null)
  const [error, setError] = useState<LedgerErrorCode | null>(null)

  const linked = result?.ok === true && result.value.linked
  const monitors =
    result?.ok === true
      ? [...result.value.monitors].sort(
          (a, b) => MONITOR_KEYS.indexOf(a.monitorKey) - MONITOR_KEYS.indexOf(b.monitorKey),
        )
      : []

  return (
    <SettingsSection
      id="vigias"
      title="Vigias"
      description="Cada vigia olha uma coisa nos seus lançamentos e avisa na tela de avisos e, se você quiser, no Telegram. Sem IA: são regras feitas no próprio app."
    >
      {result === null ? (
        <p role="status" className="text-sm text-muted-foreground">
          Carregando…
        </p>
      ) : !result.ok ? (
        <p role="alert" className="text-sm text-destructive">
          {LEDGER_ERROR_MESSAGES[result.error]}
        </p>
      ) : (
        <ul className="flex flex-col gap-4">
          {monitors.map((monitor) => {
            const persona = PERSONAS[monitor.monitorKey]
            const id = `vigia-${monitor.monitorKey}`
            const channelId = `${id}-telegram`
            return (
              <li key={monitor.id} className="flex flex-col gap-1">
                <div className="flex min-h-11 items-start gap-3">
                  <Checkbox
                    id={id}
                    checked={monitor.enabled}
                    disabled={pending !== null}
                    aria-labelledby={`${id}-nome`}
                    aria-describedby={`${id}-descricao`}
                    onCheckedChange={(value) => {
                      setPending(monitor.id)
                      setError(null)
                      void gateway.setMonitorEnabled(monitor.id, value === true).then((outcome) => {
                        setPending(null)
                        if (!outcome.ok) setError(outcome.error)
                        reload()
                      })
                    }}
                  />
                  {/* A linha inteira liga e desliga: no celular, a caixinha sozinha é pequena. */}
                  <Label htmlFor={id} className="flex min-h-11 flex-1 flex-col items-start gap-0.5">
                    <span id={`${id}-nome`} className="leading-snug">
                      {persona.name}
                    </span>
                    <span
                      id={`${id}-descricao`}
                      className="text-sm font-normal text-muted-foreground"
                    >
                      {persona.watches}
                    </span>
                  </Label>
                </div>
                <div className="flex min-h-11 items-center gap-3 pl-8">
                  <Checkbox
                    id={channelId}
                    checked={linked && monitor.channel === 'telegram'}
                    disabled={!linked || !monitor.enabled || pending !== null}
                    onCheckedChange={(value) => {
                      setPending(monitor.id)
                      setError(null)
                      void gateway
                        .setMonitorChannel(monitor.id, value === true ? 'telegram' : 'app')
                        .then((outcome) => {
                          setPending(null)
                          if (!outcome.ok) setError(outcome.error)
                          reload()
                        })
                    }}
                  />
                  <Label htmlFor={channelId} className="min-h-11 flex-1 text-sm font-normal">
                    Também no Telegram
                  </Label>
                </div>
              </li>
            )
          })}
        </ul>
      )}
      {error !== null && (
        <p role="alert" className="text-sm text-destructive">
          {LEDGER_ERROR_MESSAGES[error]}
        </p>
      )}
      {result?.ok === true && !linked && (
        <p className="text-sm text-muted-foreground">
          Para receber no Telegram, vincule o bot na seção Telegram, aqui nos Ajustes.
        </p>
      )}
      <p className="text-sm">
        <Link to={PATHS.alerts} className="font-medium underline underline-offset-4">
          Ver os avisos
        </Link>
      </p>
    </SettingsSection>
  )
}
