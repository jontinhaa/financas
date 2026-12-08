/**
 * Política de senha (ADR 0011).
 *
 * Espelha a configuração do Supabase Auth (`minimum_password_length` e
 * `password_requirements` em supabase/config.jsonc). Quem decide de verdade é o
 * servidor; esta cópia existe para a pessoa ver o problema antes de enviar.
 * Se mudar uma, mude a outra: apps/web/src/features/auth/domain/passwordPolicy.config.test.ts
 * confere as duas.
 */
import { z } from 'zod'

export const PASSWORD_MIN_LENGTH = 12
/** O bcrypt do Auth só considera os primeiros 72 bytes; acima disso o Auth recusa. */
export const PASSWORD_MAX_BYTES = 72

export type PasswordIssue =
  'too_short' | 'too_long' | 'missing_lowercase' | 'missing_uppercase' | 'missing_digit'

/** Conta code points e bytes UTF-8 sem depender de TextEncoder (o core não tem DOM nem Node). */
function measure(text: string): { codePoints: number; utf8Bytes: number } {
  let codePoints = 0
  let utf8Bytes = 0
  for (const char of text) {
    const cp = char.codePointAt(0) ?? 0
    codePoints += 1
    utf8Bytes += cp < 0x80 ? 1 : cp < 0x800 ? 2 : cp < 0x10000 ? 3 : 4
  }
  return { codePoints, utf8Bytes }
}

/**
 * Lista o que falta na senha. Vazia = senha aceita pela política.
 * O mínimo conta caracteres (code points), o que é igual ou mais exigente que o
 * servidor; o máximo conta bytes, como o bcrypt.
 */
export function passwordIssues(password: string): PasswordIssue[] {
  const issues: PasswordIssue[] = []
  const { codePoints, utf8Bytes } = measure(password)
  if (codePoints < PASSWORD_MIN_LENGTH) issues.push('too_short')
  if (utf8Bytes > PASSWORD_MAX_BYTES) issues.push('too_long')
  if (!/\p{Ll}/u.test(password)) issues.push('missing_lowercase')
  if (!/\p{Lu}/u.test(password)) issues.push('missing_uppercase')
  if (!/\d/.test(password)) issues.push('missing_digit')
  return issues
}

export const passwordSchema = z.string().superRefine((value, ctx) => {
  for (const issue of passwordIssues(value)) {
    ctx.addIssue({ code: 'custom', message: issue })
  }
})
