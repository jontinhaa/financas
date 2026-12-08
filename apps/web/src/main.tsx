import './index.css'

import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { createBrowserRouter, RouterProvider } from 'react-router'

import { routes } from './app/routes.tsx'
import { createSupabaseAuthGateway } from './features/auth/data/supabaseAuthGateway.ts'
import { AuthProvider } from './features/auth/session/AuthProvider.tsx'
import { createSupabase } from './lib/supabase.ts'

// Composição: o único lugar que liga a interface ao Supabase de verdade.
const gateway = createSupabaseAuthGateway(createSupabase())
const router = createBrowserRouter(routes)

const root = document.getElementById('root')
if (!root) throw new Error('elemento #root não encontrado')

createRoot(root).render(
  <StrictMode>
    <AuthProvider gateway={gateway}>
      <RouterProvider router={router} />
    </AuthProvider>
  </StrictMode>,
)
