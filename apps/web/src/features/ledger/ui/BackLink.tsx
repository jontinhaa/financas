import { ChevronLeft } from 'lucide-react'
import { Link } from 'react-router'

/** "‹ Categorias": volta para a tela de cima, com alvo de toque de 44 px. */
export function BackLink({ to, label }: { to: string; label: string }) {
  return (
    <Link
      to={to}
      className="inline-flex min-h-11 items-center gap-1 self-start text-sm text-muted-foreground [@media(hover:hover)_and_(pointer:fine)]:hover:text-foreground"
    >
      <ChevronLeft aria-hidden className="size-4" />
      {label}
    </Link>
  )
}
