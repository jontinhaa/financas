import { useState, type RefObject } from 'react'
import type { z } from 'zod'

import { useFocusFirstError } from '../../../lib/useFocusFirstError.ts'
import type { AuthErrorCode, Result } from '../domain/errors.ts'
import { fieldErrors } from '../domain/schemas.ts'

/**
 * Envio de formulário padronizado: valida com Zod, mostra erro por campo,
 * trava o botão enquanto envia e mostra o erro do servidor traduzido.
 */
export function useAuthForm<S extends z.ZodType>(
  schema: S,
  action: (values: z.output<S>) => Promise<Result<unknown> | undefined>,
  /** Ref do <form>, criada na tela, para levar o foco ao primeiro erro. */
  formRef: RefObject<HTMLFormElement | null>,
) {
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [formError, setFormError] = useState<AuthErrorCode | null>(null)
  const [pending, setPending] = useState(false)
  useFocusFirstError(formRef, errors)

  async function submit(values: unknown): Promise<boolean> {
    const parsed = schema.safeParse(values)
    if (!parsed.success) {
      setErrors(fieldErrors(parsed.error))
      return false
    }
    setErrors({})
    setFormError(null)
    setPending(true)
    try {
      const result = await action(parsed.data)
      if (result !== undefined && !result.ok) {
        setFormError(result.error)
        return false
      }
      return true
    } finally {
      setPending(false)
    }
  }

  return { errors, formError, setFormError, pending, submit }
}

/** Valores de um <form> como objeto simples (todos os campos são texto aqui). */
export function formValues(form: HTMLFormElement): Record<string, string> {
  const result: Record<string, string> = {}
  new FormData(form).forEach((value, key) => {
    if (typeof value === 'string') result[key] = value
  })
  return result
}
