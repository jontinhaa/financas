import { useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router'

import { FormField } from '../../../components/form-field.tsx'
import { PasswordChecklist } from '../../../components/password-checklist.tsx'
import { PasswordInput } from '../../../components/password-input.tsx'
import { Button } from '../../../components/ui/button.tsx'
import { Input } from '../../../components/ui/input.tsx'
import { PATHS } from '@financas/app-data/auth/domain/authStep.ts'
import { ok } from '@financas/app-data/auth/domain/errors.ts'
import { signUpSchema } from '@financas/app-data/auth/domain/schemas.ts'
import { useAuth } from '@financas/app-data/auth/session/useAuth.ts'
import { AuthLayout } from './AuthLayout.tsx'
import { FormError } from './FormError.tsx'
import { formValues, useAuthForm } from './useAuthForm.ts'

export function SignUpPage() {
  const { gateway } = useAuth()
  const navigate = useNavigate()
  const [password, setPassword] = useState('')
  const formRef = useRef<HTMLFormElement>(null)
  const form = useAuthForm(
    signUpSchema,
    async ({ email, password: pw }) => {
      const result = await gateway.signUp(email, pw)
      // Mesmo destino para e-mail novo, já cadastrado ou fora da lista de
      // convidados: a tela não revela qual é (anti-enumeração, ADR 0011).
      if (result.ok || result.error === 'signup_closed') {
        await navigate(PATHS.checkEmail, { state: { email } })
        return ok(undefined)
      }
      return result
    },
    formRef,
  )

  return (
    <AuthLayout
      title="Criar conta"
      description="Só o e-mail e uma senha forte. Depois você confirma o e-mail e ativa o 2FA."
      footer={
        <span className="text-muted-foreground">
          Já tem conta?{' '}
          <Link className="text-link underline-offset-4 hover:underline" to={PATHS.signIn}>
            Entrar
          </Link>
        </span>
      }
    >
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
            <Input {...control} name="email" type="email" autoComplete="email" inputMode="email" />
          )}
        </FormField>
        <FormField
          label="Senha"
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
        <p className="text-sm text-muted-foreground">
          No primeiro acesso, você lê e aceita a{' '}
          <Link
            className="text-link underline underline-offset-4"
            to={PATHS.privacy}
            target="_blank"
            rel="noopener"
          >
            política de privacidade
          </Link>{' '}
          antes de usar o app.
        </p>
        <Button type="submit" disabled={form.pending}>
          {form.pending ? 'Criando…' : 'Criar conta'}
        </Button>
      </form>
    </AuthLayout>
  )
}
