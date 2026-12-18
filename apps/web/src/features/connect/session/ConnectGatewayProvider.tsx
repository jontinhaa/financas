import type { ReactNode } from 'react'

import type { ConnectGateway } from '../data/connectGateway.ts'
import { ConnectGatewayContext } from './connectContext.ts'

export function ConnectGatewayProvider({
  gateway,
  children,
}: {
  gateway: ConnectGateway
  children: ReactNode
}) {
  return <ConnectGatewayContext value={gateway}>{children}</ConnectGatewayContext>
}
