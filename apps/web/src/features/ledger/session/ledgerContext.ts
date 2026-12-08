import { createContext } from 'react'

import type { LedgerGateway } from '../data/ledgerGateway.ts'
import type { LedgerErrorCode } from '../domain/errors.ts'
import type { Account, Category, Tag } from '../domain/types.ts'

/** A porta, injetada na raiz (main.tsx ou o teste). */
export const LedgerGatewayContext = createContext<LedgerGateway | null>(null)

/**
 * Contas e categorias da pessoa, carregadas uma vez ao entrar e usadas por
 * quase toda tela. Só existe dentro da moldura logada (AppShell): ao sair, o
 * provedor desmonta e os dados somem da memória junto.
 */
export interface LedgerData {
  status: 'loading' | 'ready' | 'error'
  error: LedgerErrorCode | null
  /** Ativas e arquivadas. */
  accounts: readonly Account[]
  /** Ativas e arquivadas. */
  categories: readonly Category[]
  /** Em ordem de nome. */
  tags: readonly Tag[]
  reload: () => void
}

export const LedgerDataContext = createContext<LedgerData | null>(null)
