import { cardLimit, type Cents } from '@financas/core'

import { formatBRL } from '@financas/app-data/lib/format.ts'
import { cn } from '../../../lib/utils.ts'
import { Balance } from '../../ledger/ui/Amount.tsx'

/**
 * Limite disponível com a barra do quanto está usado. A barra é só visual: o
 * texto ao lado diz os mesmos números para quem não enxerga a cor.
 */
export function LimitBar({ limitCents, balanceCents }: { limitCents: Cents; balanceCents: Cents }) {
  const { usedCents, availableCents } = cardLimit(limitCents, balanceCents)
  // Só para desenhar a barra: a conta de dinheiro já foi feita no core.
  const percent = limitCents === 0 ? 100 : Math.min(100, Math.round((usedCents / limitCents) * 100))
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-baseline justify-between gap-4 text-sm">
        <span className="text-muted-foreground">Limite disponível</span>
        <Balance cents={availableCents} className="font-semibold" />
      </div>
      <div aria-hidden className="h-2 overflow-hidden rounded-full bg-muted">
        <div
          className={cn(
            'h-full rounded-full',
            availableCents < 0 ? 'bg-destructive' : 'bg-primary',
          )}
          style={{ width: `${String(percent)}%` }}
        />
      </div>
      <p className="text-sm text-muted-foreground">
        {availableCents < 0
          ? `Passou ${formatBRL(-availableCents)} do limite de ${formatBRL(limitCents)}.`
          : `Usado ${formatBRL(usedCents)} de ${formatBRL(limitCents)}, com as parcelas futuras.`}
      </p>
    </div>
  )
}
