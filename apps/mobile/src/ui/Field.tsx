import { useState, type Ref } from 'react'
import {
  StyleSheet,
  TextInput,
  View,
  type TextInputInstance,
  type TextInputProps,
} from 'react-native'

import { color, radius, type } from '../theme/tokens.ts'
import { Txt } from './Txt.tsx'

export function Field({
  label,
  error,
  ref,
  ...props
}: TextInputProps & { label: string; error?: string | undefined; ref?: Ref<TextInputInstance> }) {
  const [focused, setFocused] = useState(false)
  const border = error !== undefined ? color.expense : focused ? color.link : color.trace
  return (
    <View style={styles.wrap}>
      <Txt as="subheadMedium" tone="sub">
        {label}
      </Txt>
      <TextInput
        ref={ref}
        accessibilityLabel={label}
        placeholderTextColor={color.sub}
        selectionColor={color.link}
        cursorColor={color.link}
        keyboardAppearance="dark"
        maxFontSizeMultiplier={1.35}
        {...props}
        onFocus={(event) => {
          setFocused(true)
          props.onFocus?.(event)
        }}
        onBlur={(event) => {
          setFocused(false)
          props.onBlur?.(event)
        }}
        style={[styles.input, { borderColor: border }, props.style]}
      />
      {error !== undefined && (
        <Txt as="footnote" tone="expenseText" accessibilityLiveRegion="polite">
          {error}
        </Txt>
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  wrap: { gap: 6 },
  input: {
    ...type.body,
    lineHeight: undefined,
    minHeight: 56,
    paddingHorizontal: 16,
    borderRadius: radius.field,
    borderWidth: 1,
    // Translúcido: aparece no fundo preto e também dentro da folha de vidro.
    backgroundColor: color.onGlass,
    color: color.ink,
  },
})
