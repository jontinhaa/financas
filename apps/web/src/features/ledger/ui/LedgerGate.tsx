import type { ReactNode } from 'react'

import { Button } from '../../../components/ui/button.tsx'
import { useLedgerData } from '@financas/app-data/ledger/session/useLedger.ts'
import { LedgerError } from './LedgerError.tsx'

/** Só mostra a tela quando contas e categorias chegaram; senão, espera ou erro. */
export function LedgerGate({ children }: { children: ReactNode }) {
  const { status, error, reload } = useLedgerData()
  if (status === 'loading') {
    return (
      <p role="status" className="text-sm text-muted-foreground">
        Carregando…
      </p>
    )
  }
  if (status === 'error') {
    return (
      <div className="flex flex-col items-start gap-3">
        <LedgerError code={error} />
        <Button variant="outline" onClick={reload}>
          Tentar de novo
        </Button>
      </div>
    )
  }
  return children
}
