import { cn } from '../../../lib/utils.ts'

/**
 * Rosto do Financin. Por enquanto, uma carinha desenhada aqui mesmo (SVG com
 * as cores do tema, claro e escuro).
 *
 * Para trocar pela foto (ADR 0021):
 * 1. salve a imagem quadrada em `apps/web/src/assets/financin/` (ex.: financin.webp, 256×256);
 * 2. troque a linha abaixo por: `import FINANCIN_PHOTO from '../../../assets/financin/financin.webp'`
 *    (e apague o `const`).
 * O resto do app usa só este componente, então nada mais muda.
 */
const FINANCIN_PHOTO: string | null = null

export function FinancinAvatar({ className }: { className?: string }) {
  if (FINANCIN_PHOTO !== null) {
    return (
      <img
        src={FINANCIN_PHOTO}
        alt=""
        aria-hidden
        className={cn('size-10 shrink-0 rounded-full object-cover', className)}
      />
    )
  }
  return (
    <svg
      viewBox="0 0 64 64"
      aria-hidden
      focusable="false"
      className={cn('size-10 shrink-0', className)}
    >
      <circle cx="32" cy="32" r="30" className="fill-primary" />
      <circle
        cx="32"
        cy="32"
        r="25"
        fill="none"
        strokeWidth="1.5"
        className="stroke-primary-foreground opacity-25"
      />
      <g className="origin-center [transform-box:fill-box] motion-safe:animate-financin-blink">
        <ellipse cx="23" cy="29" rx="5.5" ry="7" className="fill-primary-foreground" />
        <ellipse cx="41" cy="29" rx="5.5" ry="7" className="fill-primary-foreground" />
        <circle cx="24" cy="31" r="3" className="fill-primary" />
        <circle cx="42" cy="31" r="3" className="fill-primary" />
        <circle cx="25.2" cy="29.6" r="1.1" className="fill-primary-foreground" />
        <circle cx="43.2" cy="29.6" r="1.1" className="fill-primary-foreground" />
      </g>
      <ellipse cx="15.5" cy="40" rx="4" ry="2.5" className="fill-expense opacity-45" />
      <ellipse cx="48.5" cy="40" rx="4" ry="2.5" className="fill-expense opacity-45" />
      <path
        d="M26.5 41.5 Q32 47 37.5 41.5"
        fill="none"
        strokeWidth="3"
        strokeLinecap="round"
        className="stroke-primary-foreground"
      />
    </svg>
  )
}
