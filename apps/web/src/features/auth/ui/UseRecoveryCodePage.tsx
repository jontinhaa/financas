import { useRef } from 'react'
import { Link } from 'react-router'

import { FormField } from '../../../components/form-field.tsx'
import { Button } from '../../../components/ui/button.tsx'
import { Input } from '../../../components/ui/input.tsx'
import { PATHS } from '@financas/app-data/auth/domain/authStep.ts'
import { recoveryCodeSchema } from '@financas/app-data/auth/domain/schemas.ts'
import { useAuth } from '@financas/app-data/auth/session/useAuth.ts'
import { AuthLayout } from './AuthLayout.tsx'
import { FormError } from './FormError.tsx'
import { formValues, useAuthForm } from './useAuthForm.ts'

export function UseRecoveryCodePage() {
  const { gateway, refresh } = useAuth()
  const formRef = useRef<HTMLFormElement>(null)
  const form = useAuthForm(
    recoveryCodeSchema,
    async ({ code }) => {
      const result = await gateway.useRecoveryCode(code)
      if (result.ok) await refresh()
      return result
    },
    formRef,
  )

  return (
    <AuthLayout
      title="Usar código de recuperação"
      description="Use um dos 10 códigos que você guardou ao ativar o 2FA. Cada código vale uma vez."
      footer={
        <Link className="text-link underline-offset-4 hover:underline" to={PATHS.challenge}>
          Voltar para o código do app
        </Link>
      }
    >
      <p className="text-sm">
        O código desliga o 2FA antigo, encerra as outras sessões e invalida os outros códigos. Logo
        depois, você ativa o 2FA no celular novo (avisamos por e-mail) e guarda um lote novo.
      </p>
      <form
        ref={formRef}
        noValidate
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault()
          void form.submit(formValues(e.currentTarget))
        }}
      >
        <FormError code={form.formError} />
        <FormField
          label="Código de recuperação"
          error={form.errors.code}
          hint="Formato XXXX-XXXX-XXXX"
        >
          {(control) => (
            <Input
              {...control}
              name="code"
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              className="font-mono uppercase"
            />
          )}
        </FormField>
        <Button type="submit" disabled={form.pending}>
          {form.pending ? 'Conferindo…' : 'Usar código'}
        </Button>
      </form>
    </AuthLayout>
  )
}
