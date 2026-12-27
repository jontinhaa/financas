import { signInSchema } from '@financas/app-data/auth/domain/schemas.ts'
import type { SignOutNotice } from '@financas/app-data/auth/session/authContext.ts'
import { useAuth } from '@financas/app-data/auth/session/useAuth.ts'
import { useRouter } from 'expo-router'
import { useRef, useState } from 'react'
import type { TextInputInstance } from 'react-native'

import { AuthScreen } from '../features/auth/AuthScreen.tsx'
import { useAuthForm } from '../features/auth/useAuthForm.ts'
import { useSessionMode } from '../features/session/SessionRoot.tsx'
import { env } from '../lib/env.ts'
import { Button, LinkButton } from '../ui/blocks.tsx'
import { Field } from '../ui/Field.tsx'
import { Txt } from '../ui/Txt.tsx'

const NOTICES: Record<SignOutNotice, string> = {
  idle: 'Saímos da sua conta depois de 30 minutos sem uso. É só entrar de novo.',
  account_deleted: 'Conta excluída. Seus dados do app foram apagados.',
  signed_out_everywhere: 'Pronto: saímos da sua conta em todos os aparelhos.',
}

export default function SignInScreen() {
  const { gateway, refresh, notice, clearNotice } = useAuth()
  const { canDemo, hasServer, startDemo } = useSessionMode()
  const router = useRouter()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const passwordRef = useRef<TextInputInstance>(null)
  const form = useAuthForm(signInSchema, async (values) => {
    clearNotice()
    const result = await gateway.signIn(values.email, values.password)
    if (result.ok) await refresh()
    return result
  })
  const send = () => void form.submit({ email, password })

  return (
    <AuthScreen
      art
      title={hasServer ? 'Entrar' : 'Conheça o Fin4n'}
      description={
        hasServer
          ? 'Saiba quanto dá para gastar hoje, o que vence e quando o seu plano cabe.'
          : 'Saiba quanto dá para gastar hoje, o que vence e quando o seu plano cabe. Esta versão só abre com um ano de gastos inventados.'
      }
      error={form.formError ?? (notice === null ? null : NOTICES[notice])}
      footer={
        <>
          {hasServer && (
            <LinkButton
              title="Esqueci a senha"
              onPress={() => {
                router.push('/esqueci-senha')
              }}
            />
          )}
          {canDemo && hasServer && (
            <LinkButton title="Ver com dados inventados" onPress={startDemo} />
          )}
          <Txt as="caption" tone="faint" align="center">
            Fin4n {env.version}
          </Txt>
        </>
      }
    >
      {!hasServer && canDemo && <Button title="Ver com dados inventados" onPress={startDemo} />}
      {hasServer && (
        <>
          <Field
            label="E-mail"
            value={email}
            onChangeText={setEmail}
            error={form.errors.email}
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="email"
            inputMode="email"
            returnKeyType="next"
            submitBehavior="submit"
            onSubmitEditing={() => passwordRef.current?.focus()}
          />
          <Field
            ref={passwordRef}
            label="Senha"
            value={password}
            onChangeText={setPassword}
            error={form.errors.password}
            secureTextEntry
            autoCapitalize="none"
            autoComplete="current-password"
            returnKeyType="go"
            onSubmitEditing={send}
          />
          <Button
            title={form.pending ? 'Entrando…' : 'Entrar'}
            disabled={form.pending}
            onPress={send}
          />
        </>
      )}
    </AuthScreen>
  )
}
