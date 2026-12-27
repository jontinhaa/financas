import {
  AUTH_ERROR_MESSAGES,
  recoveryRegenLimitMessage,
  recoveryRegenMessage,
  type AuthErrorCode,
} from '@financas/app-data/auth/domain/errors.ts'

/** Erro ao gerar códigos: no limite de lotes, diz a hora em que libera. */
export function codesProblem(code: AuthErrorCode): string {
  return code === 'rate_limited' ? recoveryRegenLimitMessage(new Date()) : AUTH_ERROR_MESSAGES[code]
}

/** O mesmo, quando já havia um lote valendo: sem resposta, ele pode ter sido apagado. */
export const newCodesProblem = (code: AuthErrorCode): string =>
  recoveryRegenMessage(code, new Date())

export const codesFile = (codes: readonly string[]) =>
  `Fin4n: códigos de recuperação do 2FA\nCada código vale uma vez.\n\n${codes.join('\n')}\n`
