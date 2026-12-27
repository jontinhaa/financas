import type { TransactionKind } from '@financas/core'

import { cn } from '../../../lib/utils.ts'
import { KIND_LABELS } from '@financas/app-data/ledger/domain/labels.ts'

/**
 * Gasto ou receita, como dois botões lado a lado. Por baixo são rádios
 * nativos num fieldset: teclado e leitor de tela funcionam sem ARIA extra.
 */
export function KindToggle({
  name,
  value,
  onChange,
  legend = 'Tipo',
  labels = KIND_LABELS,
}: {
  name: string
  value: TransactionKind
  onChange: (kind: TransactionKind) => void
  legend?: string
  labels?: Record<TransactionKind, string>
}) {
  return (
    <fieldset className="flex flex-col gap-1.5">
      <legend className="mb-1.5 text-sm font-medium">{legend}</legend>
      <div className="grid grid-cols-2 gap-1 rounded-lg border border-input bg-muted p-1">
        {(['expense', 'income'] as const).map((kind) => (
          <label
            key={kind}
            className={cn(
              'flex h-11 cursor-pointer items-center justify-center rounded-md text-sm font-medium transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ring',
              value === kind
                ? kind === 'expense'
                  ? 'bg-secondary text-expense'
                  : 'bg-secondary text-income'
                : 'text-muted-foreground',
            )}
          >
            <input
              type="radio"
              name={name}
              value={kind}
              checked={value === kind}
              onChange={() => {
                onChange(kind)
              }}
              className="sr-only"
            />
            {labels[kind]}
          </label>
        ))}
      </div>
    </fieldset>
  )
}
