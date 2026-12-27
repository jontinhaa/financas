import { useAuth } from '@financas/app-data/auth/session/useAuth.ts'
import { Stack } from 'expo-router'
import * as SplashScreen from 'expo-splash-screen'
import { StatusBar } from 'expo-status-bar'
import { useEffect } from 'react'
import { StyleSheet } from 'react-native'
import { GestureHandlerRootView } from 'react-native-gesture-handler'
import { SafeAreaProvider } from 'react-native-safe-area-context'

import { LockGate } from '../features/lock/LockGate.tsx'
import { SessionRoot } from '../features/session/SessionRoot.tsx'
import { color } from '../theme/tokens.ts'
import { GlassProvider } from '../ui/glassMode.tsx'
import { LoadFailed } from '../features/session/LoadFailed.tsx'

export { ErrorBoundary } from '../features/session/ErrorBoundary.tsx'

void SplashScreen.preventAutoHideAsync().catch(() => undefined)
SplashScreen.setOptions({ duration: 220, fade: true })

export default function RootLayout() {
  return (
    <GestureHandlerRootView style={styles.root}>
      <SafeAreaProvider>
        <StatusBar style="light" />
        <GlassProvider>
          <SessionRoot>
            <LockGate>
              <Steps />
            </LockGate>
          </SessionRoot>
        </GlassProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  )
}

/** Cada passo da entrada abre só as telas dele (docs/arquitetura.md). */
function Steps() {
  const { step } = useAuth()
  useEffect(() => {
    if (step !== 'loading') SplashScreen.hide()
  }, [step])

  if (step === 'loading') return null
  if (step === 'error') return <LoadFailed />
  return (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: color.bg },
        animation: 'ios_from_right',
      }}
    >
      <Stack.Protected guard={step === 'ready'}>
        <Stack.Screen name="(app)" options={{ animation: 'fade' }} />
      </Stack.Protected>
      <Stack.Protected guard={step === 'signed_out'}>
        <Stack.Screen name="entrar" options={{ animation: 'fade' }} />
        <Stack.Screen name="esqueci-senha" />
      </Stack.Protected>
      <Stack.Protected guard={step === 'challenge_mfa'}>
        <Stack.Screen name="codigo" />
        <Stack.Screen name="recuperar-2fa" />
      </Stack.Protected>
      <Stack.Protected guard={step === 'accept_policy'}>
        <Stack.Screen name="politica" />
      </Stack.Protected>
      <Stack.Protected guard={step === 'enroll_mfa'}>
        <Stack.Screen name="ativar-2fa" />
      </Stack.Protected>
      <Stack.Protected guard={step === 'reset_password'}>
        <Stack.Screen name="nova-senha" />
      </Stack.Protected>
      <Stack.Protected guard={step === 'save_recovery_codes'}>
        <Stack.Screen name="codigos" />
      </Stack.Protected>
    </Stack>
  )
}

const styles = StyleSheet.create({ root: { flex: 1, backgroundColor: color.bg } })
