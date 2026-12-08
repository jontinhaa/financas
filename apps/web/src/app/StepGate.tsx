import { useState } from 'react'
import { Navigate, Outlet, useLocation } from 'react-router'

import { Alert } from '../components/ui/alert.tsx'
import { Button } from '../components/ui/button.tsx'
import { isAlwaysOpen, redirectFor } from '../features/auth/domain/authStep.ts'
import { useAuth } from '../features/auth/session/useAuth.ts'
import { AuthLayout } from '../features/auth/ui/AuthLayout.tsx'
import { SignOutButton } from '../features/auth/ui/SignOutButton.tsx'

/**
 * Guard único de rotas. Decide pelo passo da autenticação (deriveAuthStep):
 * cada passo só enxerga as próprias telas. Uma rota protegida nunca renderiza
 * sem aal2. A proteção de verdade é a RLS; isto aqui é a experiência.
 */
export function StepGate() {
  const { step } = useAuth()
  const { pathname } = useLocation()

  if (step === 'error' && !isAlwaysOpen(pathname)) return <LoadError />

  if (step === 'loading' && !isAlwaysOpen(pathname)) {
    return (
      <div className="flex min-h-dvh items-center justify-center" role="status">
        <span className="text-sm text-muted-foreground">Carregando…</span>
      </div>
    )
  }

  const target = redirectFor(step, pathname)
  if (target !== null) return <Navigate to={target} replace />
  return <Outlet />
}

/** Há sessão, mas o servidor não respondeu: nada de fingir que a pessoa saiu. */
function LoadError() {
  const { refresh } = useAuth()
  const [retrying, setRetrying] = useState(false)
  return (
    <AuthLayout
      title="Sem resposta do servidor"
      description="Sua sessão continua aberta, mas não deu para carregar a conta agora."
      footer={<SignOutButton />}
    >
      <Alert variant="warning">Confira a internet e tente de novo em instantes.</Alert>
      <Button
        disabled={retrying}
        onClick={() => {
          setRetrying(true)
          void refresh().finally(() => {
            setRetrying(false)
          })
        }}
      >
        {retrying ? 'Tentando…' : 'Tentar de novo'}
      </Button>
    </AuthLayout>
  )
}
