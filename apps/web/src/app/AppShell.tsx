import { NavLink, Outlet } from 'react-router'

import { PATHS } from '../features/auth/domain/authStep.ts'
import { useAuth } from '../features/auth/session/useAuth.ts'
import { Button } from '../components/ui/button.tsx'
import { cn } from '../lib/utils.ts'

const navClass = ({ isActive }: { isActive: boolean }) =>
  cn(
    'rounded-lg px-3 py-2 text-sm font-medium',
    isActive ? 'bg-secondary text-secondary-foreground' : 'text-muted-foreground hover:bg-muted',
  )

/** Moldura das telas logadas (passo ready). A navegação completa chega na fatia 3. */
export function AppShell() {
  const { signOut } = useAuth()
  return (
    <div className="min-h-dvh">
      <header className="border-b bg-card">
        <div className="mx-auto flex max-w-3xl items-center gap-2 px-4 py-3">
          <span className="mr-auto text-lg font-semibold tracking-tight text-primary">
            Finanças
          </span>
          <nav aria-label="Principal" className="flex gap-1">
            <NavLink to={PATHS.home} end className={navClass}>
              Início
            </NavLink>
            <NavLink to={PATHS.settings} className={navClass}>
              Configurações
            </NavLink>
          </nav>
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
      <main className="mx-auto max-w-3xl px-4 py-8">
        <Outlet />
      </main>
    </div>
  )
}
