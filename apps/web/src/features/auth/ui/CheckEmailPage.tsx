import { useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router'

import { Button } from '../../../components/ui/button.tsx'
import { PATHS } from '@financas/app-data/auth/domain/authStep.ts'
import { useAuth } from '@financas/app-data/auth/session/useAuth.ts'
import { AuthLayout } from './AuthLayout.tsx'
import { FormError } from './FormError.tsx'
import type { AuthErrorCode } from '@financas/app-data/auth/domain/errors.ts'

const RESEND_COOLDOWN_S = 60

function emailFromState(state: unknown): string | null {
  if (typeof state === 'object' && state !== null && 'email' in state) {
    const email = state.email
    return typeof email === 'string' ? email : null
  }
  return null
}

export function CheckEmailPage() {
  const { gateway } = useAuth()
  const email = emailFromState(useLocation().state)
  const [cooldown, setCooldown] = useState(RESEND_COOLDOWN_S)
  const [error, setError] = useState<AuthErrorCode | null>(null)

  useEffect(() => {
    if (cooldown <= 0) return
    const timer = window.setTimeout(() => {
      setCooldown((s) => s - 1)
    }, 1000)
    return () => {
      window.clearTimeout(timer)
    }
  }, [cooldown])

  return (
    <AuthLayout
      title="Confira seu e-mail"
      description={
        email !== null
          ? `Se ${email} puder criar conta aqui, o link de confirmação chega em instantes.`
          : 'Se o e-mail puder criar conta aqui, o link de confirmação chega em instantes.'
      }
      footer={
        <Link className="text-link underline-offset-4 hover:underline" to={PATHS.signIn}>
          Voltar para entrar
        </Link>
      }
    >
      <p className="text-sm">
        Abra o link no mesmo aparelho. Ele vale por 1 hora. Não achou? Olhe o spam.
      </p>
      <FormError code={error} />
      {email !== null && (
        <Button
          variant="outline"
          disabled={cooldown > 0}
          onClick={() => {
            setCooldown(RESEND_COOLDOWN_S)
            void gateway.resendConfirmation(email).then((r) => {
              setError(r.ok ? null : r.error)
            })
          }}
        >
          {cooldown > 0 ? `Reenviar em ${cooldown} s` : 'Reenviar link'}
        </Button>
      )}
    </AuthLayout>
  )
}
