import { Alert } from '../../../components/ui/alert.tsx'
import { AUTH_ERROR_MESSAGES, type AuthErrorCode } from '@financas/app-data/auth/domain/errors.ts'

export function FormError({ code }: { code: AuthErrorCode | null }) {
  if (code === null) return null
  return <Alert variant="destructive">{AUTH_ERROR_MESSAGES[code]}</Alert>
}
