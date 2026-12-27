import { emailOnlySchema } from '@financas/app-data/auth/domain/schemas.ts'
import { useAuth } from '@financas/app-data/auth/session/useAuth.ts'
import { useRouter } from 'expo-router'
import { useState } from 'react'

import { AuthScreen } from '../features/auth/AuthScreen.tsx'
import { useAuthForm } from '../features/auth/useAuthForm.ts'
import { Button, LinkButton } from '../ui/blocks.tsx'
import { Field } from '../ui/Field.tsx'
import { Step } from '../ui/Step.tsx'

export default function ForgotPasswordScreen() {
  const { gateway } = useAuth()
  const router = useRouter()
  const [email, setEmail] = useState('')
  const [sent, setSent] = useState(false)
  const form = useAuthForm(emailOnlySchema, async (values) => {
    const result = await gateway.requestPasswordReset(values.email)
    if (result.ok) setSent(true)
    return result
  })
  const send = () => void form.submit({ email })
  const back = () => {
    router.back()
  }
  return (
    <AuthScreen
      title={sent ? 'Confira o seu e-mail' : 'Esqueci a senha'}
      description={
        sent
          ? 'Se existir uma conta com esse e-mail, o link chega em instantes e vale por 1 hora.'
          : 'Mandamos um link para você criar uma senha nova.'
      }
      error={form.formError}
      footer={sent ? undefined : <LinkButton title="Voltar para entrar" onPress={back} />}
    >
      {sent ? (
        <>
          <Step number={1} text="Abra o link do e-mail. Ele abre no navegador." />
          <Step number={2} text="Digite o código do 2FA e crie a senha nova." />
          <Step number={3} text="Volte aqui e entre com ela." />
          <Button title="Voltar para entrar" onPress={back} />
        </>
      ) : (
        <>
          <Field
            label="E-mail"
            value={email}
            onChangeText={setEmail}
            error={form.errors.email}
            autoFocus
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="email"
            inputMode="email"
            returnKeyType="send"
            onSubmitEditing={send}
          />
          <Button
            title={form.pending ? 'Enviando…' : 'Mandar o link'}
            disabled={form.pending}
            onPress={send}
          />
        </>
      )}
    </AuthScreen>
  )
}
