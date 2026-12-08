/**
 * Validação dos formulários de autenticação (Zod), com mensagens em pt-BR.
 * A regra da senha vem do core, a mesma que espelha o Supabase Auth.
 */
import { normalizeRecoveryCode, passwordIssues, type PasswordIssue } from '@financas/core'
import { z } from 'zod'

export const PASSWORD_ISSUE_TEXT: Record<PasswordIssue, string> = {
  too_short: 'Pelo menos 12 caracteres',
  too_long: 'No máximo 72 bytes (senha longa demais)',
  missing_lowercase: 'Uma letra minúscula',
  missing_uppercase: 'Uma letra maiúscula',
  missing_digit: 'Um número',
}

/** Itens da regra mostrados como lista de conferência ao digitar. */
export const PASSWORD_CHECKLIST: readonly PasswordIssue[] = [
  'too_short',
  'missing_lowercase',
  'missing_uppercase',
  'missing_digit',
]

const email = z
  .string()
  .trim()
  .min(1, 'Informe o e-mail.')
  .pipe(z.email('Esse e-mail não parece válido.'))

const newPassword = z.string().superRefine((value, ctx) => {
  if (passwordIssues(value).length > 0) {
    ctx.addIssue({ code: 'custom', message: 'A senha ainda não cumpre a regra.' })
  }
})

export const signInSchema = z.object({
  email,
  password: z.string().min(1, 'Informe a senha.'),
})

// Sem aceite da política aqui: ele é gravado no primeiro acesso com 2FA, na tela
// própria, com a hora do clique (ADR 0011).
export const signUpSchema = z.object({
  email,
  password: newPassword,
})

export const emailOnlySchema = z.object({ email })

export const newPasswordSchema = z
  .object({ password: newPassword, confirm: z.string() })
  .refine((v) => v.password === v.confirm, {
    error: 'As duas senhas não estão iguais.',
    path: ['confirm'],
  })

export const totpCodeSchema = z.object({
  code: z
    .string()
    .transform((v) => v.replace(/\s/g, ''))
    .pipe(z.string().regex(/^\d{6}$/, 'O código tem 6 números.')),
})

export const recoveryCodeSchema = z.object({
  code: z.string().transform((v, ctx) => {
    const normalized = normalizeRecoveryCode(v)
    if (normalized === null) {
      ctx.addIssue({ code: 'custom', message: 'Use um código no formato XXXX-XXXX-XXXX.' })
      return z.NEVER
    }
    return normalized
  }),
})

export const deleteAccountSchema = z.object({ email })

/** Erros do Zod como { campo: primeira mensagem }. */
export function fieldErrors(error: z.ZodError): Record<string, string> {
  const result: Record<string, string> = {}
  for (const issue of error.issues) {
    const key = String(issue.path[0] ?? 'form')
    result[key] ??= issue.message
  }
  return result
}
