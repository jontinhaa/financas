import { cn } from '../lib/utils.ts'

/**
 * Nome Fin4n desenhado (ADR 0034): letras de traço redondo, e o 4 e o n dividem a
 * mesma haste, como no ícone. Usa a cor do texto (currentColor), então segue o tema.
 * O nome acessível é "Fin4n"; quem estiver dentro de um link já leva esse nome.
 */
export function Wordmark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 219 100"
      role="img"
      aria-label="Fin4n"
      className={cn('h-6 w-auto', className)}
      fill="none"
      stroke="currentColor"
      strokeWidth={10}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M15 80V20H45M15 52H39" />
      <path d="M65 80V42" />
      <circle cx="65" cy="25" r="6.2" fill="currentColor" stroke="none" />
      <path d="M90 80V42M90 60Q90 42 106 42Q122 42 122 60V80" />
      <path d="M172 80V22L147 64H172" />
      <path d="M172 60Q172 42 188 42Q204 42 204 60V80" />
    </svg>
  )
}
