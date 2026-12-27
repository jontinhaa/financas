import { render } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'

import { routes } from '../app/routes.tsx'
import { AuthProvider } from '../features/auth/session/AuthProvider.tsx'
import { ConnectGatewayProvider } from '@financas/app-data/connect/session/ConnectGatewayProvider.tsx'
import { LedgerGatewayProvider } from '@financas/app-data/ledger/session/LedgerProviders.tsx'
import { FakeAuthGateway } from '@financas/app-data/testing/fakeAuthGateway.ts'
import { FakeConnectGateway } from '@financas/app-data/testing/fakeConnectGateway.ts'
import { FakeLedgerGateway } from '@financas/app-data/testing/fakeLedgerGateway.ts'

/** Renderiza o app inteiro (rotas + guard + provedores) com os gateways falsos. */
export function renderApp(
  path: string,
  gateway = new FakeAuthGateway(),
  ledger = new FakeLedgerGateway(),
  connect = new FakeConnectGateway(),
) {
  const router = createMemoryRouter(routes, { initialEntries: [path] })
  const user = userEvent.setup()
  render(
    <AuthProvider gateway={gateway}>
      <LedgerGatewayProvider gateway={ledger}>
        <ConnectGatewayProvider gateway={connect}>
          <RouterProvider router={router} />
        </ConnectGatewayProvider>
      </LedgerGatewayProvider>
    </AuthProvider>,
  )
  return { gateway, ledger, connect, router, user }
}

/** Pessoa já logada com 2FA, direto no app. */
export function renderSignedIn(
  path: string,
  ledger = new FakeLedgerGateway(),
  connect = new FakeConnectGateway(),
) {
  const gateway = new FakeAuthGateway()
  gateway.addUser()
  gateway.current = { email: 'ana@exemplo.test', level: 'aal2' }
  return renderApp(path, gateway, ledger, connect)
}
