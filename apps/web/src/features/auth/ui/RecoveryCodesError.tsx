import { Alert } from '../../../components/ui/alert.tsx'
import {
  recoveryRegenLimitMessage,
  recoveryRegenMessage,
  type AuthErrorCode,
} from '@financas/app-data/auth/domain/errors.ts'
import { FormError } from './FormError.tsx'

/**
 * Erro ao gerar códigos: no limite de lotes, diz a hora em que libera. `replacing`: havia um
 * lote valendo, e sem resposta ele pode ter sido apagado.
 */
export function RecoveryCodesError({
  code,
  replacing = false,
}: {
  code: AuthErrorCode | null
  replacing?: boolean
}) {
  if (replacing && code !== null) {
    return <Alert variant="destructive">{recoveryRegenMessage(code, new Date())}</Alert>
  }
  if (code === 'rate_limited') {
    return <Alert variant="destructive">{recoveryRegenLimitMessage(new Date())}</Alert>
  }
  return <FormError code={code} />
}
