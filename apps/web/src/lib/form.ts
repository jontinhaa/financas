import { useState, type RefObject } from 'react'
import type { z } from 'zod'

import { useFocusFirstError } from './useFocusFirstError.ts'

/** Erros do Zod como { campo: primeira mensagem }. */
export function fieldErrors(error: z.ZodError): Record<string, string> {
  const result: Record<string, string> = {}
  for (const issue of error.issues) {
    const key = String(issue.path[0] ?? 'form')
    result[key] ??= issue.message
  }
  return result
}

/** Valores de um <form> como objeto simples (todos os campos são texto aqui). */
export function formValues(form: HTMLFormElement): Record<string, string> {
  const result: Record<string, string> = {}
  new FormData(form).forEach((value, key) => {
    if (typeof value === 'string') result[key] = value
  })
  return result
}

/** Resultado de uma ação: erro esperado volta como valor, com um código do domínio. */
export type ActionOutcome<E extends string> = { ok: true } | { ok: false; error: E } | undefined

/**
 * Envio de formulário padronizado: valida com Zod, mostra erro por campo,
 * trava o botão enquanto envia e guarda o código do erro do servidor, que cada
 * feature traduz para o próprio texto.
 */
export function useSubmitForm<S extends z.ZodType, E extends string>(
  schema: S,
  action: (values: z.output<S>) => Promise<ActionOutcome<E>>,
  /** Ref do <form>, criada na tela, para levar o foco ao primeiro erro. */
  formRef: RefObject<HTMLFormElement | null>,
) {
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [formError, setFormError] = useState<E | null>(null)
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
