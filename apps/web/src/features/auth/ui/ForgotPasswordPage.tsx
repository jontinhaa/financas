import { useRef, useState } from 'react'
import { Link } from 'react-router'

import { FormField } from '../../../components/form-field.tsx'
import { Alert } from '../../../components/ui/alert.tsx'
import { Button } from '../../../components/ui/button.tsx'
import { Input } from '../../../components/ui/input.tsx'
import { PATHS } from '@financas/app-data/auth/domain/authStep.ts'
import { emailOnlySchema } from '@financas/app-data/auth/domain/schemas.ts'
import { useAuth } from '@financas/app-data/auth/session/useAuth.ts'
import { AuthLayout } from './AuthLayout.tsx'
import { FormError } from './FormError.tsx'
import { formValues, useAuthForm } from './useAuthForm.ts'

export function ForgotPasswordPage() {
  const { gateway } = useAuth()
  const [sent, setSent] = useState(false)
  const formRef = useRef<HTMLFormElement>(null)
  const form = useAuthForm(
    emailOnlySchema,
    async ({ email }) => {
      const result = await gateway.requestPasswordReset(email)
      if (result.ok) setSent(true)
      return result
    },
    formRef,
  )

  return (
    <AuthLayout
      title="Esqueci a senha"
      description="Mandamos um link para você criar uma senha nova."
      footer={
        <Link className="text-link underline-offset-4 hover:underline" to={PATHS.signIn}>
          Voltar para entrar
        </Link>
      }
    >
      {sent ? (
        <Alert>
          Se existir uma conta com esse e-mail, o link chega em instantes. Ele vale por 1 hora. Se o
          2FA estiver ativo, o app pede o código antes da senha nova.
        </Alert>
      ) : (
        <>
          <FormError code={form.formError} />
          <form
            ref={formRef}
            noValidate
            className="flex flex-col gap-4"
            onSubmit={(e) => {
              e.preventDefault()
              void form.submit(formValues(e.currentTarget))
            }}
          >
            <FormField label="E-mail" error={form.errors.email}>
              {(control) => (
                <Input
                  {...control}
                  name="email"
                  type="email"
                  autoComplete="email"
                  inputMode="email"
                />
              )}
            </FormField>
            <Button type="submit" disabled={form.pending}>
              {form.pending ? 'Enviando…' : 'Mandar link'}
            </Button>
          </form>
        </>
      )}
    </AuthLayout>
  )
}
