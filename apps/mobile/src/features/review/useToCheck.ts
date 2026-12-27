/**
 * Uma fila só para conferir (ADR 0055): o que o banco avisou, o que a fatura automática não
 * resolveu e o que veio do extrato. O Início e Lançamentos mostram o mesmo número.
 */
import { plural } from '@financas/app-data/import/domain/importText.ts'
import { useLedgerGateway } from '@financas/app-data/ledger/session/useLedger.ts'
import { useLoad } from '@financas/app-data/lib/useLoad.ts'
import { countToReview } from '@financas/app-data/review/leftovers.ts'
import { useCallback } from 'react'

import { useWaitingNotices } from '../notices/NoticesScreen.tsx'

export interface ToCheck {
  total: number
  title: string
  /** De onde veio cada parte. */
  detail: string
}

/** null = nada esperando. */
export function useToCheck(): ToCheck | null {
  const gateway = useLedgerGateway()
  const load = useCallback(() => countToReview(gateway), [gateway])
  const { result } = useLoad('para-revisar', load)
  const notices = useWaitingNotices().length
  const imported = result?.ok === true ? result.value : 0
  const total = notices + imported
  if (total === 0) return null
  return {
    total,
    title: `${String(total)} para conferir`,
    detail: [
      ...(notices > 0 ? [plural(notices, 'aviso do banco', 'avisos do banco')] : []),
      ...(imported > 0 ? [`${String(imported)} de extrato ou fatura`] : []),
    ].join(' e '),
  }
}
