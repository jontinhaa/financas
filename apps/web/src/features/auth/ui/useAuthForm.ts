import type { RefObject } from 'react'
import type { z } from 'zod'

import { useSubmitForm } from '../../../lib/form.ts'
import type { AuthErrorCode, Result } from '@financas/app-data/auth/domain/errors.ts'

export { formValues } from '../../../lib/form.ts'

/** Envio de formulário das telas de autenticação (erros do tipo AuthErrorCode). */
export function useAuthForm<S extends z.ZodType>(
  schema: S,
  action: (values: z.output<S>) => Promise<Result<unknown> | undefined>,
  formRef: RefObject<HTMLFormElement | null>,
) {
  return useSubmitForm<S, AuthErrorCode>(schema, action, formRef)
}
