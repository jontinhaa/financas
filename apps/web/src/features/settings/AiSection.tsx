import { useCallback, useId, useState } from 'react'
import { Link } from 'react-router'

import { Checkbox } from '../../components/ui/checkbox.tsx'
import { Label } from '../../components/ui/label.tsx'
import { useLoad } from '../../lib/useLoad.ts'
import { PATHS } from '../auth/domain/authStep.ts'
import { PRIVACY_POLICY_VERSION } from '../legal/policy.ts'
import { LEDGER_ERROR_MESSAGES, type LedgerErrorCode } from '../ledger/domain/errors.ts'
import { useLedgerGateway } from '../ledger/session/useLedger.ts'
import { SettingsSection } from './SettingsSection.tsx'

/**
 * IA opcional (ADR 0019). Começa desligada; ligar e desligar ficam
 * registrados em consents, como o aceite da política. Vale para o app e para
 * o bot do Telegram.
 */
export function AiSection() {
  const gateway = useLedgerGateway()
  const load = useCallback(() => gateway.getAiEnabled(), [gateway])
  const { result, reload } = useLoad('ai-enabled', load)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<LedgerErrorCode | null>(null)
  const id = useId()

  return (
    <SettingsSection
      id="ia"
      title="IA"
      description="Quando o app ou o bot não entendem uma frase ou pergunta, a IA tenta. Começa desligada."
    >
      <ul className="flex list-disc flex-col gap-1 pl-5 text-sm">
        <li>Vai só o que você digitou, com e-mail, CPF e números longos escondidos.</li>
        <li>Nunca vão saldos, totais, extratos, nem nomes de conta ou de categoria.</li>
        <li>A IA só devolve as partes da frase; quem confere e calcula é o app.</li>
        <li>
          Quem processa: Groq e Amazon (ou o provedor que esta instância usar). Até 40 vezes por
          dia.
        </li>
      </ul>
      {result === null ? (
        <p role="status" className="text-sm text-muted-foreground">
          Carregando…
        </p>
      ) : !result.ok ? (
        <p role="alert" className="text-sm text-destructive">
          {LEDGER_ERROR_MESSAGES[result.error]}
        </p>
      ) : (
        <div className="flex items-center gap-3">
          <Checkbox
            id={id}
            checked={result.value}
            disabled={busy}
            onCheckedChange={(value) => {
              setBusy(true)
              setError(null)
              void gateway.setAiEnabled(value === true, PRIVACY_POLICY_VERSION).then((outcome) => {
                setBusy(false)
                if (!outcome.ok) setError(outcome.error)
                reload()
              })
            }}
          />
          {/* O rótulo inteiro recebe o toque: faixa de 44 px no celular. */}
          <Label htmlFor={id} className="flex min-h-11 flex-1 items-center">
            Usar IA quando o app não entender
          </Label>
        </div>
      )}
      {error !== null && (
        <p role="alert" className="text-sm text-destructive">
          {LEDGER_ERROR_MESSAGES[error]}
        </p>
      )}
      <p className="text-sm text-muted-foreground">
        Detalhes na{' '}
        <Link
          to={PATHS.privacy}
          className="inline-flex min-h-11 items-center text-primary underline-offset-4 hover:underline"
        >
          política de privacidade
        </Link>
        .
      </p>
    </SettingsSection>
  )
}
