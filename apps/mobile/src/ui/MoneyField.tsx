import { formatBRL } from '@financas/app-data/lib/format.ts'
import { MAX_AMOUNT_CENTS, type Cents } from '@financas/core'
import type { TextInputProps } from 'react-native'

import { Field } from './Field.tsx'

/** Campo de valor em formulário: só algarismos, os centavos entram pela direita. */
export function MoneyField({
  cents,
  zero = false,
  onChange,
  ...props
}: Omit<TextInputProps, 'value' | 'onChange' | 'onChangeText'> & {
  label: string
  error?: string | undefined
  cents: Cents
  /** Zero digitado de propósito: aparece, em vez do campo vazio. */
  zero?: boolean
  onChange: (cents: Cents) => void
}) {
  return (
    <Field
      {...props}
      value={cents === 0 && !zero ? '' : formatBRL(cents)}
      placeholder={props.placeholder ?? 'R$ 0,00'}
      keyboardType="number-pad"
      onChangeText={(text) => {
        const next = Number(text.replace(/\D/g, '').slice(0, 13))
        onChange(Math.min(next, MAX_AMOUNT_CENTS))
      }}
    />
  )
}
