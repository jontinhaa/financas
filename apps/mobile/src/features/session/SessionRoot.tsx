/**
 * De onde vêm os dados: a conta da pessoa (Supabase) ou a demonstração. As
 * telas não sabem a diferença, porque falam só com as portas de app-data.
 */
import type { AuthGateway } from '@financas/app-data/auth/data/authGateway.ts'
import { createSupabaseAuthGateway } from '@financas/app-data/auth/data/supabaseAuthGateway.ts'
import { AuthProvider, type AuthDevice } from '@financas/app-data/auth/session/AuthProvider.tsx'
import { createSupabaseLedgerGateway } from '@financas/app-data/ledger/data/supabaseLedgerGateway.ts'
import { LedgerGatewayProvider } from '@financas/app-data/ledger/session/LedgerProviders.tsx'
import { noteLedgerChange } from '@financas/app-data/ledger/session/ledgerWrites.ts'
import type { ConnectionsGateway } from '@financas/app-data/connect/data/connectGateway.ts'
import { createSupabaseConnections } from '@financas/app-data/connect/data/supabaseConnections.ts'
import { createOfflineAuthGateway } from '@financas/app-data/offline/offlineAuthGateway.ts'
import {
  createOfflineLedgerGateway,
  type LocalStore,
  type OfflineLedgerGateway,
} from '@financas/app-data/offline/offlineLedgerGateway.ts'
import {
  createSupabaseReleaseGateway,
  type ReleaseGateway,
} from '@financas/app-data/release/release.ts'
import { FakeAuthGateway } from '@financas/app-data/testing/fakeAuthGateway.ts'
import { CLAUDE_CLIENT, FakeConnectGateway } from '@financas/app-data/testing/fakeConnectGateway.ts'
import { FakeLedgerGateway } from '@financas/app-data/testing/fakeLedgerGateway.ts'
import { addDays, toLocalDate } from '@financas/core'
import { createContext, use, useCallback, useMemo, useState, type ReactNode } from 'react'

import { createDemoLedger } from '../../demo/demoLedger.ts'
import { sessionStorage } from '../../lib/deviceStorage.ts'
import { env } from '../../lib/env.ts'
import { forgetOutbox } from '../../lib/files.ts'
import { createSupabase } from '../../lib/supabase.ts'
import { clearAlerts } from '../alerts/device.ts'
import { forgetReturn } from '../auth/afterCodes.ts'
import { useIdle } from '../lock/useIdle.ts'
import { closeInbox, pauseInbox } from '../notices/inbox.ts'
import { clearWidget } from '../phone/widget.ts'
import { LocalLedgerProvider } from '../sync/LedgerDoor.tsx'

interface Gateways {
  auth: AuthGateway
  ledger: OfflineLedgerGateway
  device: AuthDevice
  releases: ReleaseGateway
  connections: ConnectionsGateway
}

interface SessionMode {
  isDemo: boolean
  /** Demonstração existe neste APK. */
  canDemo: boolean
  /** Este APK sabe com que servidor falar. */
  hasServer: boolean
  startDemo: () => void
  endDemo: () => void
}

/** Sem servidor não há versão nova para procurar. */
const NO_RELEASES: ReleaseGateway = {
  newer: () => Promise.resolve({ release: null }),
  downloadUrl: () => Promise.resolve(null),
}

const ReleaseContext = createContext<ReleaseGateway>(NO_RELEASES)
export const useReleases = () => use(ReleaseContext)

const ConnectionsContext = createContext<ConnectionsGateway | null>(null)
export function useConnections(): ConnectionsGateway {
  const value = use(ConnectionsContext)
  if (value === null) throw new Error('useConnections fora do SessionRoot')
  return value
}

const ModeContext = createContext<SessionMode | null>(null)

export function useSessionMode(): SessionMode {
  const value = use(ModeContext)
  if (value === null) throw new Error('useSessionMode fora do SessionRoot')
  return value
}

/** Demonstração e APK sem servidor: nada vai para o disco. */
function memoryStore(): LocalStore {
  const data = new Map<string, string>()
  return {
    getItem: (name) => Promise.resolve(data.get(name) ?? null),
    setItem: (name, value) => {
      data.set(name, value)
      return Promise.resolve()
    },
    removeItem: (name) => {
      data.delete(name)
      return Promise.resolve()
    },
  }
}

function inMemory(
  auth: AuthGateway,
  remote: FakeLedgerGateway,
  connections = new FakeConnectGateway(),
): Gateways {
  const ledger = createOfflineLedgerGateway({
    remote,
    store: memoryStore(),
    onChange: noteLedgerChange,
  })
  return {
    auth,
    ledger,
    releases: NO_RELEASES,
    connections,
    device: {
      forgetPending: () => undefined,
      clearLocalData: () => ledger.forget(false),
      useIdle: () => undefined,
    },
  }
}

let account: Gateways | null = null
function accountGateways(): Gateways {
  if (account !== null) return account
  if (env.supabase === null) {
    // Sem servidor no APK: a tela de entrada avisa e só a demonstração abre.
    account = inMemory(new FakeAuthGateway(), new FakeLedgerGateway())
    return account
  }
  const supabase = createSupabase(env.supabase)
  const auth = createOfflineAuthGateway(createSupabaseAuthGateway(supabase), sessionStorage)
  const ledger = createOfflineLedgerGateway({
    remote: createSupabaseLedgerGateway(supabase),
    store: sessionStorage,
    onChange: noteLedgerChange,
  })
  account = {
    auth,
    ledger,
    releases: createSupabaseReleaseGateway(supabase),
    connections: createSupabaseConnections(supabase, env.supabase.url),
    device: {
      forgetPending: () => undefined,
      async clearLocalData(why) {
        clearWidget()
        forgetReturn()
        if (why === 'session_lost') pauseInbox()
        else closeInbox()
        await clearAlerts()
        await Promise.all([
          auth.forgetEntry(),
          ledger.forget(why === 'session_lost'),
          forgetOutbox(),
        ])
        // Sem a chave, o que sobrar no disco não abre. Sessão que caiu sozinha a mantém:
        // o que não subiu espera a mesma pessoa entrar de novo.
        if (why === 'signed_out') await sessionStorage.destroy()
      },
      useIdle,
    },
  }
  return account
}

function demoGateways(): Gateways {
  const auth = new FakeAuthGateway()
  const user = auth.addUser({ email: 'demonstracao@exemplo.com' })
  auth.current = { email: user.email, level: 'aal2' }
  const connections = new FakeConnectGateway()
  const today = toLocalDate(new Date())
  const ago = (days: number) => `${addDays(today, -days)}T15:20:00Z`
  connections.grants.set(CLAUDE_CLIENT, ago(24))
  auth.securityEvents = [
    { id: 'demo-3', event: 'data_exported', createdAt: ago(2) },
    { id: 'demo-2', event: 'oauth_grant_approved', createdAt: ago(24) },
    { id: 'demo-1', event: 'recovery_codes_generated', createdAt: '2026-12-01T12:05:00Z' },
  ]
  return inMemory(auth, createDemoLedger(today), connections)
}

export function SessionRoot({ children }: { children: ReactNode }) {
  const [demo, setDemo] = useState<Gateways | null>(null)
  const startDemo = useCallback(() => {
    if (env.demo) setDemo(demoGateways())
  }, [])
  const endDemo = useCallback(() => {
    setDemo(null)
  }, [])
  const mode = useMemo<SessionMode>(
    () => ({
      isDemo: demo !== null,
      canDemo: env.demo,
      hasServer: env.supabase !== null,
      startDemo,
      endDemo,
    }),
    [demo, startDemo, endDemo],
  )
  const gateways = demo ?? accountGateways()
  return (
    <ModeContext value={mode}>
      <AuthProvider
        key={demo === null ? 'conta' : 'demonstracao'}
        gateway={gateways.auth}
        device={gateways.device}
      >
        <LocalLedgerProvider ledger={gateways.ledger}>
          <LedgerGatewayProvider gateway={gateways.ledger}>
            <ConnectionsContext value={gateways.connections}>
              <ReleaseContext value={gateways.releases}>{children}</ReleaseContext>
            </ConnectionsContext>
          </LedgerGatewayProvider>
        </LocalLedgerProvider>
      </AuthProvider>
    </ModeContext>
  )
}
