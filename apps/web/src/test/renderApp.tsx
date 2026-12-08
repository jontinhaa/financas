import { render } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'

import { routes } from '../app/routes.tsx'
import { AuthProvider } from '../features/auth/session/AuthProvider.tsx'
import { LedgerGatewayProvider } from '../features/ledger/session/LedgerProviders.tsx'
import { FakeAuthGateway } from './fakeAuthGateway.ts'
import { FakeLedgerGateway } from './fakeLedgerGateway.ts'

/** Renderiza o app inteiro (rotas + guard + provedores) com os gateways falsos. */
export function renderApp(
  path: string,
  gateway = new FakeAuthGateway(),
  ledger = new FakeLedgerGateway(),
) {
  const router = createMemoryRouter(routes, { initialEntries: [path] })
  const user = userEvent.setup()
  render(
    <AuthProvider gateway={gateway}>
      <LedgerGatewayProvider gateway={ledger}>
        <RouterProvider router={router} />
      </LedgerGatewayProvider>
    </AuthProvider>,
  )
  return { gateway, ledger, router, user }
}

/** Pessoa já logada com 2FA, direto no app. */
export function renderSignedIn(path: string, ledger = new FakeLedgerGateway()) {
  const gateway = new FakeAuthGateway()
  gateway.addUser()
  gateway.current = { email: 'ana@exemplo.test', level: 'aal2' }
  return renderApp(path, gateway, ledger)
}
