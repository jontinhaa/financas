/**
 * Códigos de recuperação do 2FA (ADR 0011).
 *
 * Gerados no banco (public.regenerate_recovery_codes) com este mesmo alfabeto:
 * 30 símbolos, sem os que se confundem na leitura (0/O, 1/I/L) e sem o U.
 * 12 símbolos = ~59 bits, guardados no banco só como bcrypt.
 * Exibição: XXXX-XXXX-XXXX.
 */
export const RECOVERY_CODE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTVWXYZ'
export const RECOVERY_CODE_LENGTH = 12

const VALID = new RegExp(`^[${RECOVERY_CODE_ALPHABET}]{${RECOVERY_CODE_LENGTH}}$`)

/**
 * Normaliza o que a pessoa digitou: ignora espaços e hífens, aceita minúsculas.
 * Devolve os 12 símbolos em maiúsculas, ou `null` se não for um código possível.
 */
export function normalizeRecoveryCode(input: string): string | null {
  const compact = input.replace(/[\s-]/g, '').toUpperCase()
  return VALID.test(compact) ? compact : null
}

/** "ABCD2345EFGH" → "ABCD-2345-EFGH". */
export function formatRecoveryCode(code: string): string {
  return `${code.slice(0, 4)}-${code.slice(4, 8)}-${code.slice(8, 12)}`
}
