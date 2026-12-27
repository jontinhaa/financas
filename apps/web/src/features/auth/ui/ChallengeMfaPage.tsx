import { useRef } from 'react'
import { Link } from 'react-router'

import { Button } from '../../../components/ui/button.tsx'
import { PATHS } from '@financas/app-data/auth/domain/authStep.ts'
import { totpCodeSchema } from '@financas/app-data/auth/domain/schemas.ts'
import { useAuth } from '@financas/app-data/auth/session/useAuth.ts'
import { ClaudeNotice } from '../../connect/ui/ClaudeNotice.tsx'
import { SharedNotice } from '../../share/SharedNotice.tsx'
import { AuthLayout } from './AuthLayout.tsx'
import { FormError } from './FormError.tsx'
import { SignOutButton } from './SignOutButton.tsx'
import { TotpCodeField } from './TotpCodeField.tsx'
import { formValues, useAuthForm } from './useAuthForm.ts'

export function ChallengeMfaPage() {
  const { gateway, refresh } = useAuth()
  const formRef = useRef<HTMLFormElement>(null)
  const form = useAuthForm(
    totpCodeSchema,
    async ({ code }) => {
      const result = await gateway.verifyTotp(code)
      if (result.ok) await refresh()
      return result
    },
    formRef,
  )

  return (
    <AuthLayout
      title="Código do 2FA"
      description="Abra o app autenticador e digite o código do Fin4n."
      footer={
        <>
          <Link className="text-link underline-offset-4 hover:underline" to={PATHS.useRecoveryCode}>
            Perdi o acesso ao app autenticador
          </Link>
          <SignOutButton />
        </>
      }
    >
      <ClaudeNotice step="mfa" />
      <SharedNotice step="mfa" />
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
        <TotpCodeField error={form.errors.code} />
        <Button type="submit" disabled={form.pending}>
          {form.pending ? 'Conferindo…' : 'Confirmar'}
        </Button>
      </form>
    </AuthLayout>
  )
}
