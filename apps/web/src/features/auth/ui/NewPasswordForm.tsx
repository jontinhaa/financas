import { useRef, useState } from 'react'

import { FormField } from '../../../components/form-field.tsx'
import { PasswordChecklist } from '../../../components/password-checklist.tsx'
import { PasswordInput } from '../../../components/password-input.tsx'
import { Button } from '../../../components/ui/button.tsx'
import type { Result } from '@financas/app-data/auth/domain/errors.ts'
import { newPasswordSchema } from '@financas/app-data/auth/domain/schemas.ts'
import { FormError } from './FormError.tsx'
import { formValues, useAuthForm } from './useAuthForm.ts'

/** Senha nova + confirmação, usado na recuperação e em Ajustes. */
export function NewPasswordForm({
  submitLabel,
  onSubmit,
}: {
  submitLabel: string
  onSubmit: (password: string) => Promise<Result<void>>
}) {
  const [password, setPassword] = useState('')
  const formRef = useRef<HTMLFormElement>(null)
  const form = useAuthForm(newPasswordSchema, ({ password: pw }) => onSubmit(pw), formRef)

  return (
    <form
      ref={formRef}
      noValidate
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault()
        const target = e.currentTarget
        void form.submit(formValues(target)).then((done) => {
          if (done) {
            target.reset()
            setPassword('')
          }
        })
      }}
    >
      <FormError code={form.formError} />
      <FormField
        label="Senha nova"
        error={form.errors.password}
        hint={<PasswordChecklist password={password} />}
      >
        {(control) => (
          <PasswordInput
            {...control}
            name="password"
            autoComplete="new-password"
            value={password}
            onChange={(e) => {
              setPassword(e.target.value)
            }}
          />
        )}
      </FormField>
      <FormField label="Repita a senha nova" error={form.errors.confirm}>
        {(control) => <PasswordInput {...control} name="confirm" autoComplete="new-password" />}
      </FormField>
      <Button type="submit" disabled={form.pending}>
        {form.pending ? 'Salvando…' : submitLabel}
      </Button>
    </form>
  )
}
