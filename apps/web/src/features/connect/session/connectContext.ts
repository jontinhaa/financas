import { createContext, use } from 'react'

import type { ConnectGateway } from '../data/connectGateway.ts'

export const ConnectGatewayContext = createContext<ConnectGateway | null>(null)

export function useConnectGateway(): ConnectGateway {
  const gateway = use(ConnectGatewayContext)
  if (gateway === null) throw new Error('useConnectGateway fora do ConnectGatewayProvider')
  return gateway
}
