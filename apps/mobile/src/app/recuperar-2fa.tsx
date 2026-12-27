import { recoveryCodeSchema } from '@financas/app-data/auth/domain/schemas.ts'
import { useAuth } from '@financas/app-data/auth/session/useAuth.ts'
import { useRouter } from 'expo-router'
import { useState } from 'react'

import { AuthScreen } from '../features/auth/AuthScreen.tsx'
import { useAuthForm } from '../features/auth/useAuthForm.ts'
import { Button, LinkButton } from '../ui/blocks.tsx'
import { Field } from '../ui/Field.tsx'
import { Txt } from '../ui/Txt.tsx'

export default function UseRecoveryCodeScreen() {
  const { gateway, refresh } = useAuth()
  const router = useRouter()
  const [code, setCode] = useState('')
  const form = useAuthForm(recoveryCodeSchema, async (values) => {
    const result = await gateway.useRecoveryCode(values.code)
    if (result.ok) await refresh()
    return result
  })
  const send = () => void form.submit({ code })
  return (
    <AuthScreen
      title="Usar código de recuperação"
      description="Um dos 10 códigos que você guardou ao ativar o 2FA. Cada um vale uma vez."
      error={form.formError}
      footer={
        <LinkButton
          title="Voltar para o código do autenticador"
          onPress={() => {
            router.back()
          }}
        />
      }
    >
      <Txt as="subhead" tone="sub">
        Ele desliga o 2FA antigo, encerra as outras sessões e invalida os outros códigos. Logo
        depois, você ativa o 2FA de novo e guarda um lote novo.
      </Txt>
      <Field
        label="Código de recuperação"
        placeholder="XXXX-XXXX-XXXX"
        value={code}
        onChangeText={setCode}
        error={form.errors.code}
        autoFocus
        autoCapitalize="characters"
        autoCorrect={false}
        autoComplete="off"
        spellCheck={false}
        returnKeyType="go"
        onSubmitEditing={send}
      />
      <Button
        title={form.pending ? 'Conferindo…' : 'Usar o código'}
        disabled={form.pending}
        onPress={send}
      />
    </AuthScreen>
  )
}
