import type { Cents } from '@financas/core'

import { formatBRL, formatSignedBRL } from '@financas/app-data/lib/format.ts'
import { cn } from '../../../lib/utils.ts'

/**
 * Valor de lançamento: verde para entrada, vermelho para saída (cores
 * reservadas no design system), sempre com sinal, para não depender da cor.
 */
export function Amount({ cents, className }: { cents: Cents; className?: string }) {
  return (
    <span
      className={cn(
        'tabular-nums',
        cents > 0 ? 'text-income' : cents < 0 ? 'text-expense' : '',
        className,
      )}
    >
      {formatSignedBRL(cents)}
    </span>
  )
}

/** Saldo: sem sinal de "+", vermelho só quando negativo. */
export function Balance({ cents, className }: { cents: Cents; className?: string }) {
  return (
    <span className={cn('tabular-nums', cents < 0 && 'text-expense', className)}>
      {formatBRL(cents)}
    </span>
  )
}
