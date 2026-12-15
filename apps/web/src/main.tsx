import './index.css'

import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { createBrowserRouter, RouterProvider } from 'react-router'

import { routes } from './app/routes.tsx'
import { createSupabaseAuthGateway } from './features/auth/data/supabaseAuthGateway.ts'
import { AuthProvider } from './features/auth/session/AuthProvider.tsx'
import { createSupabaseLedgerGateway } from './features/ledger/data/supabaseLedgerGateway.ts'
import { LedgerGatewayProvider } from './features/ledger/session/LedgerProviders.tsx'
import { UpdatePrompt } from './features/pwa/UpdatePrompt.tsx'
import { capturePendingShare } from './features/share/pendingShare.ts'
import { createSupabase } from './lib/supabase.ts'

// Composição: o único lugar que liga a interface ao Supabase de verdade.
const supabase = createSupabase()
const gateway = createSupabaseAuthGateway(supabase)
const ledgerGateway = createSupabaseLedgerGateway(supabase)

const root = document.getElementById('root')
if (!root) throw new Error('elemento #root não encontrado')
const container = root

function render() {
  const router = createBrowserRouter(routes)
  createRoot(container).render(
    <StrictMode>
      <AuthProvider gateway={gateway}>
        <LedgerGatewayProvider gateway={ledgerGateway}>
          <RouterProvider router={router} />
        </LedgerGatewayProvider>
      </AuthProvider>
      <UpdatePrompt />
    </StrictMode>,
  )
}

// Antes do roteador: o texto do compartilhar (fatia 13b) sai do Cache do
// service worker e o endereço fica limpo, mesmo que o login redirecione. Se
// isso falhar, o app abre do mesmo jeito: nunca uma tela em branco.
void capturePendingShare().then(render, render)
