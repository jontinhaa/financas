import { totpCodeSchema } from '@financas/app-data/auth/domain/schemas.ts'
import { useAuth } from '@financas/app-data/auth/session/useAuth.ts'
import { useRouter } from 'expo-router'
import { useState } from 'react'

import { AuthScreen } from '../features/auth/AuthScreen.tsx'
import { CodeField } from '../features/auth/CodeField.tsx'
import { useAuthForm } from '../features/auth/useAuthForm.ts'
import { Button, LinkButton } from '../ui/blocks.tsx'
import { LeaveAccount } from '../features/sync/LeaveAccount.tsx'

export default function ChallengeScreen() {
  const { gateway, refresh } = useAuth()
  const router = useRouter()
  const [code, setCode] = useState('')
  const form = useAuthForm(totpCodeSchema, async (values) => {
    const result = await gateway.verifyTotp(values.code)
    if (result.ok) await refresh()
    else setCode('')
    return result
  })

  return (
    <AuthScreen
      title="Código do 2FA"
      description="Abra o app autenticador e digite o código do Fin4n."
      error={form.formError}
      footer={
        <>
          <LinkButton
            title="Perdi o acesso ao autenticador"
            onPress={() => {
              router.push('/recuperar-2fa')
            }}
          />
          <LeaveAccount title="Usar outra conta" />
        </>
      }
    >
      <CodeField
        value={code}
        onChange={setCode}
        onComplete={(full) => void form.submit({ code: full })}
        error={form.errors.code}
        disabled={form.pending}
        autoFocus
      />
      <Button
        title={form.pending ? 'Conferindo…' : 'Confirmar'}
        disabled={form.pending}
        onPress={() => void form.submit({ code })}
      />
    </AuthScreen>
  )
}
