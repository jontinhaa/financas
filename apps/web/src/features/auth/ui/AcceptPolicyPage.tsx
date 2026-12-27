import { useState } from 'react'
import { Link } from 'react-router'

import { Button } from '../../../components/ui/button.tsx'
import { Checkbox } from '../../../components/ui/checkbox.tsx'
import { Label } from '../../../components/ui/label.tsx'
import { ClaudeNotice } from '../../connect/ui/ClaudeNotice.tsx'
import { PRIVACY_POLICY_VERSION } from '@financas/app-data/legal/policy.ts'
import { PATHS } from '@financas/app-data/auth/domain/authStep.ts'
import type { AuthErrorCode } from '@financas/app-data/auth/domain/errors.ts'
import { useAuth } from '@financas/app-data/auth/session/useAuth.ts'
import { AuthLayout } from './AuthLayout.tsx'
import { FormError } from './FormError.tsx'
import { SignOutButton } from './SignOutButton.tsx'

export function AcceptPolicyPage() {
  const { gateway, refresh } = useAuth()
  const [accepted, setAccepted] = useState(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<AuthErrorCode | null>(null)

  return (
    <AuthLayout
      title="Política de privacidade"
      description="Antes de continuar, leia e aceite a versão atual da política."
      footer={<SignOutButton />}
    >
      <ClaudeNotice step="policy" />
      <p className="text-sm">
        Em resumo: guardamos só o que você digita ou importa, para fazer o app funcionar. Outras
        contas não enxergam os seus dados, e você pode exportar ou apagar tudo quando quiser.
      </p>
      <Link
        className="text-sm text-link underline underline-offset-4"
        to={PATHS.privacy}
        target="_blank"
        rel="noopener"
      >
        Ler a política completa (versão {PRIVACY_POLICY_VERSION})
      </Link>
      <FormError code={error} />
      <div className="flex items-start gap-3">
        <Checkbox
          id="aceite-politica"
          checked={accepted}
          onCheckedChange={(v) => {
            setAccepted(v === true)
          }}
        />
        <Label htmlFor="aceite-politica" className="font-normal leading-snug">
          Li e aceito a política de privacidade.
        </Label>
      </div>
      <Button
        disabled={!accepted || pending}
        onClick={() => {
          setPending(true)
          void gateway.recordConsent(PRIVACY_POLICY_VERSION, true).then(async (result) => {
            setPending(false)
            if (result.ok) await refresh()
            else setError(result.error)
          })
        }}
      >
        Continuar
      </Button>
    </AuthLayout>
  )
}
