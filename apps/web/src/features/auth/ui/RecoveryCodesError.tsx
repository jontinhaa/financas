import { Alert } from '../../../components/ui/alert.tsx'
import { recoveryRegenLimitMessage, type AuthErrorCode } from '../domain/errors.ts'
import { FormError } from './FormError.tsx'

/** Erro ao gerar códigos: no limite de lotes, diz a hora em que libera. */
export function RecoveryCodesError({ code }: { code: AuthErrorCode | null }) {
  if (code === 'rate_limited') {
    return <Alert variant="destructive">{recoveryRegenLimitMessage(new Date())}</Alert>
  }
  return <FormError code={code} />
}
