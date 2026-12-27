/** Senha nova duas vezes, com a regra conferida enquanto digita. */
import type { Result } from '@financas/app-data/auth/domain/errors.ts'
import {
  newPasswordSchema,
  PASSWORD_CHECKLIST,
  PASSWORD_ISSUE_TEXT,
} from '@financas/app-data/auth/domain/schemas.ts'
import { passwordIssues } from '@financas/core'
import { useRef, useState } from 'react'
import { StyleSheet, View, type TextInputInstance } from 'react-native'

import { color } from '../../theme/tokens.ts'
import { Button } from '../../ui/blocks.tsx'
import { Field } from '../../ui/Field.tsx'
import { Check, Eye, EyeOff, Minus } from '../../ui/icons.ts'
import { Press } from '../../ui/Press.tsx'
import { Txt } from '../../ui/Txt.tsx'
import { FormError } from './FormError.tsx'
import { useAuthForm } from './useAuthForm.ts'

export function NewPasswordForm({
  submitLabel,
  onSubmit,
}: {
  submitLabel: string
  onSubmit: (password: string) => Promise<Result<void>>
}) {
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [shown, setShown] = useState(false)
  const again = useRef<TextInputInstance>(null)
  const form = useAuthForm(newPasswordSchema, (values) => onSubmit(values.password))
  const send = () => void form.submit({ password, confirm })
  const issues = passwordIssues(password)
  const secret = {
    secureTextEntry: !shown,
    autoCapitalize: 'none',
    autoCorrect: false,
    autoComplete: 'new-password',
  } as const

  return (
    <View style={styles.form}>
      <FormError text={form.formError} />
      <Field
        {...secret}
        label="Senha nova"
        value={password}
        onChangeText={setPassword}
        error={form.errors.password}
        returnKeyType="next"
        submitBehavior="submit"
        onSubmitEditing={() => again.current?.focus()}
      />
      <View style={styles.rules}>
        {PASSWORD_CHECKLIST.map((issue) => {
          const done = password !== '' && !issues.includes(issue)
          const Icon = done ? Check : Minus
          return (
            <View
              key={issue}
              style={styles.rule}
              accessible
              accessibilityLabel={`${PASSWORD_ISSUE_TEXT[issue]}: ${done ? 'certo' : 'falta'}`}
            >
              <Icon size={16} strokeWidth={2.6} color={done ? color.income : color.faint} />
              <Txt as="footnote" tone={done ? 'ink' : 'sub'}>
                {PASSWORD_ISSUE_TEXT[issue]}
              </Txt>
            </View>
          )
        })}
      </View>
      <Field
        {...secret}
        ref={again}
        label="Repita a senha nova"
        value={confirm}
        onChangeText={setConfirm}
        error={form.errors.confirm}
        returnKeyType="go"
        onSubmitEditing={send}
      />
      <Press
        style={styles.show}
        accessibilityRole="switch"
        accessibilityState={{ checked: shown }}
        accessibilityLabel="Mostrar as senhas"
        onPress={() => {
          setShown((value) => !value)
        }}
      >
        {shown ? <EyeOff size={18} color={color.link} /> : <Eye size={18} color={color.link} />}
        <Txt as="subheadMedium" tone="link">
          {shown ? 'Esconder as senhas' : 'Mostrar as senhas'}
        </Txt>
      </Press>
      <Button
        title={form.pending ? 'Salvando…' : submitLabel}
        disabled={form.pending}
        onPress={send}
      />
    </View>
  )
}

const styles = StyleSheet.create({
  form: { gap: 16 },
  rules: { gap: 6, marginTop: -4, paddingHorizontal: 4 },
  rule: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  show: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 8,
    minHeight: 48,
    paddingHorizontal: 4,
    marginVertical: -8,
  },
})
