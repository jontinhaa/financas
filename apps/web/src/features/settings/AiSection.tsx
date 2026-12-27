import { useCallback, useId, useState } from 'react'
import { Link } from 'react-router'

import { Checkbox } from '../../components/ui/checkbox.tsx'
import { Label } from '../../components/ui/label.tsx'
import { useLoad } from '@financas/app-data/lib/useLoad.ts'
import { PATHS } from '@financas/app-data/auth/domain/authStep.ts'
import { PRIVACY_POLICY_VERSION } from '@financas/app-data/legal/policy.ts'
import type { AiConsentKind } from '@financas/app-data/ledger/data/ledgerGateway.ts'
import {
  LEDGER_ERROR_MESSAGES,
  type LedgerErrorCode,
} from '@financas/app-data/ledger/domain/errors.ts'
import { useLedgerGateway } from '@financas/app-data/ledger/session/useLedger.ts'
import { SettingsSection } from './SettingsSection.tsx'

/**
 * Liga e desliga um consentimento. Começa desligado; cada toque vira uma linha
 * nova em consents, como o aceite da política.
 */
function ConsentToggle({ kind, label }: { kind: AiConsentKind; label: string }) {
  const gateway = useLedgerGateway()
  const load = useCallback(() => gateway.getAiEnabled(kind), [gateway, kind])
  const { result, reload } = useLoad(`consent-${kind}`, load)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<LedgerErrorCode | null>(null)
  const id = useId()

  return (
    <>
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
              void gateway
                .setAiEnabled(value === true, PRIVACY_POLICY_VERSION, kind)
                .then((outcome) => {
                  setBusy(false)
                  if (!outcome.ok) setError(outcome.error)
                  reload()
                })
            }}
          />
          {/* O rótulo inteiro recebe o toque: faixa de 44 px no celular. */}
          <Label htmlFor={id} className="flex min-h-11 flex-1 items-center">
            {label}
          </Label>
        </div>
      )}
      {error !== null && (
        <p role="alert" className="text-sm text-destructive">
          {LEDGER_ERROR_MESSAGES[error]}
        </p>
      )}
    </>
  )
}

/**
 * IA opcional (ADR 0019) e transcrição de áudio do bot (fatia 13). São dois
 * consentimentos separados: o áudio vai inteiro ao provedor, sem a máscara
 * que o texto tem, então o "sim" da IA de texto não cobre a voz.
 */
export function AiSection() {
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
      <ConsentToggle kind="ai_processing" label="Usar IA quando o app não entender" />

      <h3 className="pt-2 font-medium">Áudio no Telegram</h3>
      <ul className="flex list-disc flex-col gap-1 pl-5 text-sm">
        <li>
          Você manda um áudio de até 30 segundos ao bot, e ele vira um lançamento para você
          conferir.
        </li>
        <li>
          O áudio vai inteiro para a Groq (ou o provedor desta instância) transcrever: sua voz e
          tudo o que der para ouvir. Aqui não dá para esconder CPF ou nomes antes, como no texto.
        </li>
        <li>Volta só o texto. Dali em diante, o caminho é o mesmo da frase digitada.</li>
        <li>
          O app não guarda o áudio. O áudio fica no Telegram, como qualquer mensagem, e você apaga
          por lá.
        </li>
        <li>Até 300 segundos de áudio por dia (cada áudio conta pelo menos 10).</li>
      </ul>
      <ConsentToggle kind="voice_transcription" label="Transcrever meus áudios no Telegram" />
      <p className="text-sm text-muted-foreground">
        Fale só o gasto, longe de outras vozes. Ex.: açaí 40 no inter.
      </p>

      <p className="text-sm text-muted-foreground">
        Detalhes na{' '}
        <Link
          to={PATHS.privacy}
          className="inline-flex min-h-11 items-center text-link underline-offset-4 hover:underline"
        >
          política de privacidade
        </Link>
        .
      </p>
    </SettingsSection>
  )
}
