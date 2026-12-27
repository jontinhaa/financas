/**
 * Entre o login e as telas: abre a cópia do aparelho de quem entrou, confere o
 * servidor ao voltar para o app e avisa as telas quando algo muda.
 */
import { useAuth } from '@financas/app-data/auth/session/useAuth.ts'
import {
  ledgerWriteVersion,
  noteLedgerChange,
  subscribeLedgerWrites,
} from '@financas/app-data/ledger/session/ledgerWrites.ts'
import { DataVersionContext } from '@financas/app-data/lib/useLoad.ts'
import type {
  LedgerSyncStatus,
  OfflineLedgerGateway,
} from '@financas/app-data/offline/offlineLedgerGateway.ts'
import { toLocalDate } from '@financas/core'
import {
  createContext,
  use,
  useEffect,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react'
import { AppState } from 'react-native'

const LocalLedgerContext = createContext<OfflineLedgerGateway | null>(null)

export function LocalLedgerProvider({
  ledger,
  children,
}: {
  ledger: OfflineLedgerGateway
  children: ReactNode
}) {
  return <LocalLedgerContext value={ledger}>{children}</LocalLedgerContext>
}

/** A camada do aparelho: fila, sincronização e "Desfazer". Dados, só pelo useLedgerGateway. */
export function useLocalLedger(): OfflineLedgerGateway {
  const value = use(LocalLedgerContext)
  if (value === null) throw new Error('useLocalLedger fora do LocalLedgerProvider')
  return value
}

export function useSyncStatus(): LedgerSyncStatus {
  const ledger = useLocalLedger()
  return useSyncExternalStore(ledger.subscribe, ledger.status)
}

const DAY_CHECK_MS = 30_000

export function LedgerDoor({ children }: { children: ReactNode }) {
  const ledger = useLocalLedger()
  const { session } = useAuth()
  const owner = session?.email ?? null
  const [opened, setOpened] = useState<string | null>(null)
  const version = useSyncExternalStore(subscribeLedgerWrites, ledgerWriteVersion)

  useEffect(() => {
    if (owner === null) return
    let active = true
    void ledger.open(owner).then(() => {
      if (active) setOpened(owner)
    })
    return () => {
      active = false
    }
  }, [ledger, owner])

  useEffect(() => {
    // Virou o dia com o app aberto: "hoje" muda em toda tela (falha V).
    let day = toLocalDate(new Date())
    const checkDay = () => {
      const now = toLocalDate(new Date())
      if (now === day) return
      day = now
      noteLedgerChange()
    }
    const timer = setInterval(checkDay, DAY_CHECK_MS)
    const listener = AppState.addEventListener('change', (state) => {
      if (state !== 'active') return
      checkDay()
      void ledger.syncIfStale()
    })
    return () => {
      clearInterval(timer)
      listener.remove()
    }
  }, [ledger])

  if (owner === null || opened !== owner) return null
  return <DataVersionContext value={version}>{children}</DataVersionContext>
}
