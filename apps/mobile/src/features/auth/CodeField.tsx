/** Os 6 números do app autenticador. Com `onComplete`, já confere ao completar. */
import { StyleSheet } from 'react-native'

import { type } from '../../theme/tokens.ts'
import { Field } from '../../ui/Field.tsx'

export function CodeField({
  value,
  onChange,
  onComplete,
  error,
  disabled = false,
  autoFocus = false,
}: {
  value: string
  onChange: (code: string) => void
  /** Sem ele, a pessoa confirma no botão. */
  onComplete?: (code: string) => void
  error?: string | undefined
  disabled?: boolean
  autoFocus?: boolean
}) {
  return (
    <Field
      label="Código de 6 números"
      value={value}
      onChangeText={(text) => {
        const digits = text.replace(/\D/g, '').slice(0, 6)
        onChange(digits)
        if (digits.length === 6) onComplete?.(digits)
      }}
      error={error}
      autoFocus={autoFocus}
      inputMode="numeric"
      autoComplete="one-time-code"
      editable={!disabled}
      style={styles.code}
    />
  )
}

const styles = StyleSheet.create({
  // Grande e espaçado: dá para conferir com o autenticador num olhar.
  code: {
    ...type.number,
    lineHeight: undefined,
    minHeight: 68,
    textAlign: 'center',
    letterSpacing: 10,
    // O espaço também sobra depois do último número: devolve para o meio.
    paddingLeft: 26,
    fontVariant: ['tabular-nums'],
  },
})
