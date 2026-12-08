import { render } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'

import { routes } from '../app/routes.tsx'
import { AuthProvider } from '../features/auth/session/AuthProvider.tsx'
import { FakeAuthGateway } from './fakeAuthGateway.ts'

/** Renderiza o app inteiro (rotas + guard + provedor) com o gateway falso. */
export function renderApp(path: string, gateway = new FakeAuthGateway()) {
  const router = createMemoryRouter(routes, { initialEntries: [path] })
  const user = userEvent.setup()
  render(
    <AuthProvider gateway={gateway}>
      <RouterProvider router={router} />
    </AuthProvider>,
  )
  return { gateway, router, user }
}
