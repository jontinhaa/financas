/** Consentimentos de IA (ADR 0019) e de voz: desligados de fábrica, e cada toque fica registrado. */
import { PRIVACY_POLICY_VERSION } from '@financas/app-data/legal/policy.ts'
import type { AiConsentKind } from '@financas/app-data/ledger/data/ledgerGateway.ts'
import { LEDGER_ERROR_MESSAGES } from '@financas/app-data/ledger/domain/errors.ts'
import { useLedgerGateway } from '@financas/app-data/ledger/session/useLedger.ts'
import { useLoad } from '@financas/app-data/lib/useLoad.ts'
import type { LucideIcon } from 'lucide-react-native'
import { useCallback, useState } from 'react'

import { chart } from '../../theme/tokens.ts'
import { Tile } from '../../ui/blocks.tsx'
import { Sparkles } from '../../ui/icons.ts'
import { SwitchRow } from '../../ui/SwitchRow.tsx'
import { useToast } from '../../ui/Toast.tsx'

export const AiSwitch = () => (
  <ConsentSwitch
    kind="ai_processing"
    icon={Sparkles}
    title="Ajuda da IA"
    detail="Só quando ele não entende"
  />
)

export function ConsentSwitch({
  kind,
  icon,
  title,
  detail,
}: {
  kind: AiConsentKind
  icon: LucideIcon
  title: string
  detail: string
}) {
  const gateway = useLedgerGateway()
  const toast = useToast()
  const load = useCallback(() => gateway.getAiEnabled(kind), [gateway, kind])
  const { result, reload } = useLoad(`consentimento-${kind}`, load)
  const [busy, setBusy] = useState(false)
  return (
    <SwitchRow
      inset
      leading={<Tile icon={icon} tint={chart[5]} />}
      title={title}
      detail={result?.ok === false ? LEDGER_ERROR_MESSAGES[result.error] : detail}
      value={result?.ok === true && result.value}
      disabled={busy || result?.ok !== true}
      onChange={(value) => {
        setBusy(true)
        void gateway.setAiEnabled(value, PRIVACY_POLICY_VERSION, kind).then((outcome) => {
          setBusy(false)
          if (!outcome.ok) toast({ tone: 'problem', text: LEDGER_ERROR_MESSAGES[outcome.error] })
          reload()
        })
      }}
    />
  )
}
