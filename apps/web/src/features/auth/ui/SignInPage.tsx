import { useRef, useState } from 'react'
import { Link } from 'react-router'

import { FormField } from '../../../components/form-field.tsx'
import { PasswordInput } from '../../../components/password-input.tsx'
import { Alert } from '../../../components/ui/alert.tsx'
import { Button } from '../../../components/ui/button.tsx'
import { Input } from '../../../components/ui/input.tsx'
import { PATHS } from '@financas/app-data/auth/domain/authStep.ts'
import { signInSchema } from '@financas/app-data/auth/domain/schemas.ts'
import type { SignOutNotice } from '@financas/app-data/auth/session/authContext.ts'
import { useAuth } from '@financas/app-data/auth/session/useAuth.ts'
import { ClaudeNotice } from '../../connect/ui/ClaudeNotice.tsx'
import { SharedNotice } from '../../share/SharedNotice.tsx'
import { AuthLayout } from './AuthLayout.tsx'
import { FormError } from './FormError.tsx'
import { formValues, useAuthForm } from './useAuthForm.ts'

const NOTICES: Record<SignOutNotice, string> = {
  idle: 'Saímos da sua conta depois de 30 minutos sem uso. É só entrar de novo.',
  account_deleted: 'Conta excluída. Seus dados do app foram apagados.',
  signed_out_everywhere: 'Pronto: saímos da sua conta em todos os aparelhos.',
}

export function SignInPage() {
  const { gateway, refresh, notice, clearNotice } = useAuth()
  const [unconfirmed, setUnconfirmed] = useState<string | null>(null)
  const [resent, setResent] = useState(false)
  const formRef = useRef<HTMLFormElement>(null)
  const form = useAuthForm(
    signInSchema,
    async ({ email, password }) => {
      clearNotice()
      const result = await gateway.signIn(email, password)
      if (!result.ok && result.error === 'email_not_confirmed') setUnconfirmed(email)
      if (result.ok) await refresh()
      return result
    },
    formRef,
  )

  return (
    <AuthLayout
      title="Entrar"
      description="Use o e-mail e a senha da sua conta. Depois, o código do app autenticador."
      footer={
        <>
          <Link className="text-link underline-offset-4 hover:underline" to={PATHS.forgotPassword}>
            Esqueci a senha
          </Link>
          <span className="text-muted-foreground">
            Ainda não tem conta?{' '}
            <Link className="text-link underline-offset-4 hover:underline" to={PATHS.signUp}>
              Criar conta
            </Link>
          </span>
        </>
      }
    >
      <ClaudeNotice step="sign_in" />
      <SharedNotice step="sign_in" />
      {notice !== null && <Alert>{NOTICES[notice]}</Alert>}
      <FormError code={form.formError} />
      {unconfirmed !== null && (
        <Button
          variant="outline"
          disabled={resent}
          onClick={() => {
            void gateway.resendConfirmation(unconfirmed).then(() => {
              setResent(true)
            })
          }}
        >
          {resent ? 'Link reenviado, confira o e-mail' : 'Reenviar link de confirmação'}
        </Button>
      )}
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
            <Input {...control} name="email" type="email" autoComplete="email" inputMode="email" />
          )}
        </FormField>
        <FormField label="Senha" error={form.errors.password}>
          {(control) => (
            <PasswordInput {...control} name="password" autoComplete="current-password" />
          )}
        </FormField>
        <Button type="submit" disabled={form.pending}>
          {form.pending ? 'Entrando…' : 'Entrar'}
        </Button>
      </form>
    </AuthLayout>
  )
}
