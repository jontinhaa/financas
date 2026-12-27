import './index.css'

import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { createBrowserRouter, RouterProvider } from 'react-router'

import { routes } from './app/routes.tsx'
import { createSupabaseAuthGateway } from '@financas/app-data/auth/data/supabaseAuthGateway.ts'
import { AuthProvider } from './features/auth/session/AuthProvider.tsx'
import { createSupabaseConnectGateway } from './features/connect/data/supabaseConnectGateway.ts'
import { capturePendingConsent } from './features/connect/pendingConsent.ts'
import { ConnectGatewayProvider } from '@financas/app-data/connect/session/ConnectGatewayProvider.tsx'
import { createSupabaseLedgerGateway } from '@financas/app-data/ledger/data/supabaseLedgerGateway.ts'
import { LedgerGatewayProvider } from '@financas/app-data/ledger/session/LedgerProviders.tsx'
import { UpdatePrompt } from './features/pwa/UpdatePrompt.tsx'
import { capturePendingShare } from './features/share/pendingShare.ts'
import { readEnv } from './lib/env.ts'
import { createSupabase } from './lib/supabase.ts'

// Composição: o único lugar que liga a interface ao Supabase de verdade.
const supabase = createSupabase()
const gateway = createSupabaseAuthGateway(supabase)
const ledgerGateway = createSupabaseLedgerGateway(supabase)
const env = readEnv()
const connectGateway = createSupabaseConnectGateway(supabase, {
  supabaseUrl: env.VITE_SUPABASE_URL,
  publishableKey: env.VITE_SUPABASE_PUBLISHABLE_KEY,
})

const root = document.getElementById('root')
if (!root) throw new Error('elemento #root não encontrado')
const container = root

function render() {
  const router = createBrowserRouter(routes)
  createRoot(container).render(
    <StrictMode>
      <AuthProvider gateway={gateway}>
        <LedgerGatewayProvider gateway={ledgerGateway}>
          <ConnectGatewayProvider gateway={connectGateway}>
            <RouterProvider router={router} />
          </ConnectGatewayProvider>
        </LedgerGatewayProvider>
      </AuthProvider>
      <UpdatePrompt />
    </StrictMode>,
  )
}

// Antes do roteador: o pedido do Claude (fatia 19) sai do endereço e espera
// no sessionStorage, para sobreviver ao login e ao 2FA.
capturePendingConsent()

// Antes do roteador: o texto do compartilhar (fatia 13b) sai do Cache do
// service worker e o endereço fica limpo, mesmo que o login redirecione. Se
// isso falhar, o app abre do mesmo jeito: nunca uma tela em branco.
void capturePendingShare().then(render, render)
