import { Alert } from '../../../components/ui/alert.tsx'
import {
  LEDGER_ERROR_MESSAGES,
  type LedgerErrorCode,
} from '@financas/app-data/ledger/domain/errors.ts'

export function LedgerError({ code }: { code: LedgerErrorCode | null }) {
  if (code === null) return null
  return <Alert variant="destructive">{LEDGER_ERROR_MESSAGES[code]}</Alert>
}
