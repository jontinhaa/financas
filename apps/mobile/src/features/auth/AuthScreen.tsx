import { useState, type ReactNode } from 'react'
import { KeyboardAvoidingView, ScrollView, StyleSheet, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { color, space } from '../../theme/tokens.ts'
import { StrokeArt } from '../../ui/StrokeArt.tsx'
import { Txt } from '../../ui/Txt.tsx'
import { Wordmark } from '../../ui/Wordmark.tsx'
import { FormError } from './FormError.tsx'

/** Menos que isto (teclado aberto, tela baixa), o desenho sai e o formulário fica. */
const ART_MIN = 190

/**
 * Moldura das telas antes de entrar: a marca se desenha no espaço que sobra, e
 * o formulário fica embaixo, perto do dedo.
 */
export function AuthScreen({
  title,
  description,
  error,
  children,
  footer,
  art = false,
}: {
  title: string
  description: string
  error?: string | null
  children: ReactNode
  footer?: ReactNode
  art?: boolean
}) {
  const [room, setRoom] = useState(0)
  const insets = useSafeAreaInsets()
  return (
    <KeyboardAvoidingView behavior="padding" style={styles.screen}>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[
          styles.content,
          { paddingTop: insets.top + 24, paddingBottom: insets.bottom + 24 },
        ]}
      >
        <View style={styles.logo}>
          <Wordmark height={34} />
        </View>
        {art && (
          <View
            style={styles.art}
            onLayout={(event) => {
              setRoom(event.nativeEvent.layout.height)
            }}
          >
            {room >= ART_MIN && <StrokeArt name="mark" progress={1} width={300} />}
          </View>
        )}
        <View style={styles.text}>
          <Txt as="largeTitle" accessibilityRole="header">
            {title}
          </Txt>
          <Txt tone="sub">{description}</Txt>
        </View>
        <View style={styles.form}>
          <FormError text={error} />
          {children}
        </View>
        <View style={[styles.footer, !art && styles.push]}>{footer}</View>
      </ScrollView>
    </KeyboardAvoidingView>
  )
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bg },
  content: { flexGrow: 1, paddingHorizontal: space.gutter + 4 },
  logo: { marginLeft: -3.4, marginBottom: 40 },
  art: { flexGrow: 1, flexBasis: 0, alignItems: 'center', justifyContent: 'center' },
  text: { gap: 8, marginBottom: 24 },
  form: { gap: 16 },
  footer: { paddingTop: 16, gap: 4 },
  push: { flexGrow: 1, justifyContent: 'flex-end' },
})
