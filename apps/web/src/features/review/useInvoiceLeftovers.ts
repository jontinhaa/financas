import { useLedgerGateway } from '@financas/app-data/ledger/session/useLedger.ts'
import { useLoad } from '@financas/app-data/lib/useLoad.ts'
import { useCallback } from 'react'

/** null = ainda sem resposta. Falhar aqui não esconde a fila de importados. */
export function useInvoiceLeftovers() {
  const gateway = useLedgerGateway()
  const load = useCallback(() => gateway.getInvoiceLeftovers(), [gateway])
  const { result, reload } = useLoad('invoice-leftovers', load)
  return { left: result?.ok === true ? result.value : null, reload }
}
