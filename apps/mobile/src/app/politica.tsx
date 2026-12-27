import { AUTH_ERROR_MESSAGES } from '@financas/app-data/auth/domain/errors.ts'
import { useAuth } from '@financas/app-data/auth/session/useAuth.ts'
import { PRIVACY_POLICY_VERSION } from '@financas/app-data/legal/policy.ts'
import { openURL } from 'expo-linking'
import { useState } from 'react'

import { AuthScreen } from '../features/auth/AuthScreen.tsx'
import { fullDate } from '../features/ledger/days.ts'
import { env } from '../lib/env.ts'
import { Button, LinkButton } from '../ui/blocks.tsx'
import { CheckLine } from '../ui/CheckLine.tsx'
import { LeaveAccount } from '../features/sync/LeaveAccount.tsx'

export default function PolicyScreen() {
  const { gateway, refresh } = useAuth()
  const [accepted, setAccepted] = useState(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const web = env.webUrl

  async function accept() {
    setPending(true)
    const result = await gateway.recordConsent(PRIVACY_POLICY_VERSION, true)
    if (result.ok) await refresh()
    else setError(AUTH_ERROR_MESSAGES[result.error])
    setPending(false)
  }

  return (
    <AuthScreen
      title="Política de privacidade"
      description="Guardamos só o que você digita ou importa, para fazer o app funcionar. Outras contas não enxergam os seus dados, e você pode exportar ou apagar tudo quando quiser."
      error={error}
      footer={<LeaveAccount />}
    >
      {web !== null && (
        <LinkButton
          title={`Ler a política de ${fullDate(PRIVACY_POLICY_VERSION)}`}
          onPress={() => void openURL(`${web}/privacidade`)}
        />
      )}
      <CheckLine
        text="Li e aceito a política de privacidade."
        checked={accepted}
        onChange={setAccepted}
      />
      <Button title="Continuar" disabled={!accepted || pending} onPress={() => void accept()} />
    </AuthScreen>
  )
}
