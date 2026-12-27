import { AuthProvider as SharedAuthProvider } from '@financas/app-data/auth/session/AuthProvider.tsx'
import type { AuthDevice } from '@financas/app-data/auth/session/AuthProvider.tsx'
import type { AuthGateway } from '@financas/app-data/auth/data/authGateway.ts'
import type { ReactNode } from 'react'

import { clearRuntimeCaches } from '../../../lib/clearRuntimeCaches.ts'
import { forgetPendingConsent } from '../../connect/pendingConsent.ts'
import { forgetPendingShare } from '../../share/pendingShare.ts'
import { useIdleLogout } from './useIdleLogout.ts'

const browser: AuthDevice = {
  forgetPending: () => {
    forgetPendingShare()
    forgetPendingConsent()
  },
  clearLocalData: async () => {
    await clearRuntimeCaches()
  },
  useIdle: useIdleLogout,
}

/** A sessão é a mesma do app de celular; aqui entra só o que é do navegador. */
export function AuthProvider({ gateway, children }: { gateway: AuthGateway; children: ReactNode }) {
  return (
    <SharedAuthProvider gateway={gateway} device={browser}>
      {children}
    </SharedAuthProvider>
  )
}
