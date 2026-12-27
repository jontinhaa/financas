import { FinancinProvider } from '@financas/app-data/financin/session/FinancinProvider.tsx'
import { LedgerDataProvider } from '@financas/app-data/ledger/session/LedgerProviders.tsx'
import { router, Stack } from 'expo-router'
import { useEffect } from 'react'

import { AlertSync } from '../../features/alerts/AlertSync.tsx'
import { takeReturn } from '../../features/auth/afterCodes.ts'
import { PhoneSync } from '../../features/phone/PhoneSync.tsx'
import { LedgerDoor } from '../../features/sync/LedgerDoor.tsx'
import { RequiredUpdate, UpdateSync } from '../../features/update/UpdateScreen.tsx'
import { color } from '../../theme/tokens.ts'
import { ToastProvider } from '../../ui/Toast.tsx'

/** Só com a pessoa dentro: ao sair, desmonta e os dados saem da memória. */
export default function AppLayout() {
  // Guardou os códigos novos: volta para a tela de onde os pediu, com o Início atrás.
  useEffect(() => {
    // Só depois de a pilha daqui existir; antes, o caminho abriria outra por cima.
    const timer = setTimeout(() => {
      const to = takeReturn()
      if (to !== null) router.push(to)
    }, 0)
    return () => {
      clearTimeout(timer)
    }
  }, [])
  return (
    <LedgerDoor>
      <LedgerDataProvider>
        <ToastProvider>
          {/* A conversa sobrevive a fechar a tela e some ao sair da conta. */}
          <FinancinProvider useHistory plans>
            <AlertSync />
            <PhoneSync />
            <UpdateSync />
            <Stack
              screenOptions={{
                headerShown: false,
                contentStyle: { backgroundColor: color.bg },
                animation: 'ios_from_right',
              }}
            >
              <Stack.Screen name="financin" options={{ animation: 'slide_from_bottom' }} />
              <Stack.Screen name="retrospectiva" options={{ animation: 'fade_from_bottom' }} />
              <Stack.Screen name="semana" options={{ animation: 'fade_from_bottom' }} />
            </Stack>
            <RequiredUpdate />
          </FinancinProvider>
        </ToastProvider>
      </LedgerDataProvider>
    </LedgerDoor>
  )
}
