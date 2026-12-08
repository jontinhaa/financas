import { createContext, use } from 'react'

export interface UnreadAlerts {
  /** null enquanto carrega ou se a contagem falhou (o sino só não mostra número). */
  count: number | null
  /** Conta de novo (depois de ler ou apagar avisos). */
  refresh: () => void
}

export const UnreadAlertsContext = createContext<UnreadAlerts | null>(null)

export function useUnreadAlerts(): UnreadAlerts {
  const value = use(UnreadAlertsContext)
  if (value === null) throw new Error('useUnreadAlerts fora do UnreadAlertsProvider')
  return value
}
