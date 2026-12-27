import { AUTH_ERROR_MESSAGES, type Result } from '@financas/app-data/auth/domain/errors.ts'
import { fieldErrors } from '@financas/app-data/lib/fieldErrors.ts'
import { useRef, useState } from 'react'
import { AccessibilityInfo } from 'react-native'
import type { z } from 'zod'

/** Valida, trava o botão enquanto envia e traduz o erro, como nas telas do site. */
export function useAuthForm<S extends z.ZodType>(
  schema: S,
  action: (values: z.output<S>) => Promise<Result<void>>,
) {
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const busy = useRef(false)

  async function submit(values: unknown): Promise<void> {
    // Toque duplo chega antes de o botão travar na tela.
    if (busy.current) return
    const parsed = schema.safeParse(values)
    if (!parsed.success) {
      const next = fieldErrors(parsed.error)
      setErrors(next)
      AccessibilityInfo.announceForAccessibility(Object.values(next)[0] ?? 'Confira os campos.')
      return
    }
    busy.current = true
    setErrors({})
    setFormError(null)
    setPending(true)
    try {
      const result = await action(parsed.data)
      if (!result.ok) {
        const message = AUTH_ERROR_MESSAGES[result.error]
        setFormError(message)
        AccessibilityInfo.announceForAccessibility(message)
      }
    } finally {
      busy.current = false
      setPending(false)
    }
  }

  return { errors, formError, pending, submit }
}
