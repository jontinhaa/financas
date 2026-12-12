import { ArrowLeftRight, Home, Plus, Settings, Shapes, Wallet, type LucideIcon } from 'lucide-react'
import { Link, NavLink, Outlet, useLocation } from 'react-router'

import { Alert } from '../components/ui/alert.tsx'
import { Button } from '../components/ui/button.tsx'
import { UnreadAlertsProvider } from '../features/alerts/session/UnreadAlertsProvider.tsx'
import { AlertsBell } from '../features/alerts/ui/AlertsBell.tsx'
import { matchesPath, PATHS } from '../features/auth/domain/authStep.ts'
import { useAuth } from '../features/auth/session/useAuth.ts'
import { FinancinProvider } from '../features/financin/session/FinancinProvider.tsx'
import { useFinancin } from '../features/financin/session/useFinancin.ts'
import { FinancinLauncher } from '../features/financin/ui/FinancinLauncher.tsx'
import { LedgerDataProvider } from '../features/ledger/session/LedgerProviders.tsx'
import { useOnline } from '../lib/useOnline.ts'
import { cn } from '../lib/utils.ts'

const NAV: { to: string; label: string; icon: LucideIcon; end?: boolean }[] = [
  { to: PATHS.home, label: 'Início', icon: Home, end: true },
  { to: PATHS.transactions, label: 'Lançamentos', icon: ArrowLeftRight },
  { to: PATHS.accounts, label: 'Contas', icon: Wallet },
  { to: PATHS.categories, label: 'Categorias', icon: Shapes },
  { to: PATHS.settings, label: 'Ajustes', icon: Settings },
]

/** Telas em que o botão "Lançar" sobraria: o próprio formulário de lançamento. */
const FORM_PATHS = [PATHS.newTransaction, PATHS.transaction]

const navClass = ({ isActive }: { isActive: boolean }) =>
  cn(
    'flex flex-1 flex-col items-center justify-center gap-0.5 rounded-lg px-1 py-1.5 text-xs font-medium md:flex-none md:flex-row md:gap-2 md:px-3 md:py-2 md:text-sm',
    isActive
      ? 'text-primary md:bg-secondary md:text-secondary-foreground'
      : 'text-muted-foreground [@media(hover:hover)_and_(pointer:fine)]:hover:bg-muted',
  )

/**
 * Moldura das telas logadas (passo ready).
 * Uma navegação só, que muda de lugar pelo tamanho da tela: barra fixa embaixo
 * no celular (alcance do polegar) e linha no topo no PC, só com texto, para
 * caber na largura do conteúdo. O mesmo vale para o
 * botão "Lançar": flutuante no celular, no cabeçalho no PC. O Financin (ADR
 * 0021) flutua em cima dele e conversa em qualquer tela, menos nos formulários.
 */
export function AppShell() {
  return (
    <LedgerDataProvider>
      <UnreadAlertsProvider>
        <FinancinProvider>
          <Shell />
        </FinancinProvider>
      </UnreadAlertsProvider>
    </LedgerDataProvider>
  )
}

function Shell() {
  const { signOut } = useAuth()
  const online = useOnline()
  const { pathname } = useLocation()
  const onForm = FORM_PATHS.some((p) => matchesPath(p, pathname))
  // Lançou pelo chat: a tela de trás monta de novo e relê saldo, painel e listas.
  const { dataVersion } = useFinancin()

  return (
    <div className="min-h-dvh">
      <header className="border-b bg-card">
        <div className="mx-auto flex max-w-3xl items-center gap-2 px-4 py-2 md:py-3">
          <Link
            to={PATHS.home}
            className="mr-auto inline-flex min-h-11 items-center text-lg font-semibold tracking-tight text-primary"
          >
            Finanças
          </Link>
          <nav
            aria-label="Principal"
            className="fixed inset-x-0 bottom-0 z-20 flex border-t bg-card px-2 pt-1 pb-[max(0.25rem,env(safe-area-inset-bottom))] md:static md:z-auto md:gap-1 md:border-0 md:bg-transparent md:p-0"
          >
            {NAV.map(({ to, label, icon: Icon, end }) => (
              <NavLink key={to} to={to} end={end ?? false} className={navClass}>
                <Icon aria-hidden className="size-5 md:hidden" />
                {label}
              </NavLink>
            ))}
          </nav>
          {!onForm && (
            <Button
              asChild
              className="fixed right-4 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-20 rounded-full shadow-md md:static md:rounded-lg md:shadow-none"
            >
              <Link to={PATHS.newTransaction}>
                <Plus aria-hidden />
                Lançar
              </Link>
            </Button>
          )}
          <AlertsBell />
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              void signOut('local')
            }}
          >
            Sair
          </Button>
        </div>
      </header>
      {!online && (
        <div className="mx-auto max-w-3xl px-4 pt-4">
          <Alert variant="warning">
            Sem internet. O que já está na tela continua aqui, mas ver outros meses, lançar e editar
            só com conexão.
          </Alert>
        </div>
      )}
      <main key={dataVersion} className="mx-auto max-w-3xl px-4 pt-6 pb-52 md:pt-8 md:pb-28">
        <Outlet />
      </main>
      {!onForm && <FinancinLauncher />}
    </div>
  )
}
