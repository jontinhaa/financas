import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'

import { PATHS } from '@financas/app-data/auth/domain/authStep.ts'
import type { AuthErrorCode } from '@financas/app-data/auth/domain/errors.ts'
import type { EmailLinkType } from '@financas/app-data/auth/data/authGateway.ts'
import { useAuth } from '@financas/app-data/auth/session/useAuth.ts'
import { AuthLayout } from './AuthLayout.tsx'
import { FormError } from './FormError.tsx'

const LINK_TYPES: readonly EmailLinkType[] = ['email', 'recovery', 'email_change']

function isLinkType(value: string | null): value is EmailLinkType {
  return value !== null && (LINK_TYPES as readonly string[]).includes(value)
}

/**
 * Destino dos links de e-mail (/auth/confirm?token_hash=...&type=...).
 * Confere o token uma vez só (o StrictMode monta o efeito duas vezes em dev).
 */
export function ConfirmPage() {
  const { gateway, refresh, startPasswordRecovery } = useAuth()
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const [verifyError, setError] = useState<AuthErrorCode | null>(null)
  const started = useRef(false)

  const tokenHash = params.get('token_hash')
  const type = params.get('type')
  const malformed = tokenHash === null || !isLinkType(type)

  useEffect(() => {
    if (started.current || tokenHash === null || !isLinkType(type)) return
    started.current = true
    void gateway.confirmEmailLink(tokenHash, type).then(async (result) => {
      if (!result.ok) {
        setError(result.error)
        return
      }
      if (type === 'recovery') startPasswordRecovery()
      await refresh()
      await navigate(type === 'email_change' ? PATHS.settings : PATHS.home, { replace: true })
    })
  }, [gateway, navigate, refresh, startPasswordRecovery, tokenHash, type])

  const error: AuthErrorCode | null = malformed ? 'link_invalid' : verifyError

  return (
    <AuthLayout
      title={error === null ? 'Conferindo o link…' : 'Link não funcionou'}
      footer={
        error !== null && (
          <>
            <Link className="text-link underline-offset-4 hover:underline" to={PATHS.signIn}>
              Ir para entrar
            </Link>
            <Link
              className="text-link underline-offset-4 hover:underline"
              to={PATHS.forgotPassword}
            >
              Pedir link de senha de novo
            </Link>
          </>
        )
      }
    >
      {error === null ? (
        <p className="text-sm text-muted-foreground" role="status">
          Só um instante.
        </p>
      ) : (
        <FormError code={error} />
      )}
    </AuthLayout>
  )
}
