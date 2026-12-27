import { Bell } from 'lucide-react'
import { Link } from 'react-router'

import { Button } from '../../../components/ui/button.tsx'
import { PATHS } from '@financas/app-data/auth/domain/authStep.ts'
import { useUnreadAlerts } from '@financas/app-data/alerts/session/unreadAlerts.ts'

/** Sino do cabeçalho: leva aos avisos e mostra quantos ainda não foram lidos. */
export function AlertsBell() {
  const { count } = useUnreadAlerts()
  const unread = count ?? 0
  const label =
    unread === 0
      ? 'Avisos'
      : `Avisos, ${unread.toLocaleString('pt-BR')} ${unread === 1 ? 'novo' : 'novos'}`

  return (
    <Button asChild variant="ghost" size="icon" className="relative">
      <Link to={PATHS.alerts} aria-label={label}>
        <Bell aria-hidden className="size-5" />
        {unread > 0 && (
          <span
            aria-hidden
            className="absolute top-0.5 right-0.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1 text-xs font-semibold text-primary-foreground"
          >
            {unread > 9 ? '9+' : unread}
          </span>
        )}
      </Link>
    </Button>
  )
}
