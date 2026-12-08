import { MONITOR_KEYS, PERSONAS } from '@financas/core'
import { useCallback, useState } from 'react'
import { Link } from 'react-router'

import { Checkbox } from '../../components/ui/checkbox.tsx'
import { Label } from '../../components/ui/label.tsx'
import { useLoad } from '../../lib/useLoad.ts'
import { PATHS } from '../auth/domain/authStep.ts'
import { LEDGER_ERROR_MESSAGES, type LedgerErrorCode } from '../ledger/domain/errors.ts'
import { useLedgerGateway } from '../ledger/session/useLedger.ts'
import { SettingsSection } from './SettingsSection.tsx'

/**
 * Liga e desliga cada vigia (ADR 0009). Canal e horário ficam para a fatia 7,
 * junto com o Telegram; por enquanto, todo aviso chega na tela de avisos.
 */
export function MonitorsSection() {
  const gateway = useLedgerGateway()
  const load = useCallback(() => gateway.listMonitors(), [gateway])
  const { result, reload } = useLoad('monitors', load)
  const [pending, setPending] = useState<string | null>(null)
  const [error, setError] = useState<LedgerErrorCode | null>(null)

  const monitors =
    result?.ok === true
      ? [...result.value].sort(
          (a, b) => MONITOR_KEYS.indexOf(a.monitorKey) - MONITOR_KEYS.indexOf(b.monitorKey),
        )
      : []

  return (
    <SettingsSection
      id="vigias"
      title="Vigias"
      description="Cada vigia olha uma coisa nos seus lançamentos e avisa na tela de avisos. Sem IA: são regras feitas no próprio app."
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
            return (
              <li key={monitor.id} className="flex min-h-11 items-start gap-3">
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
      <p className="text-sm">
        <Link to={PATHS.alerts} className="font-medium underline underline-offset-4">
          Ver os avisos
        </Link>
      </p>
    </SettingsSection>
  )
}
