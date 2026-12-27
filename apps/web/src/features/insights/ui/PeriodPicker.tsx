import type { LocalDate } from '@financas/core'
import { useId, useState, type SubmitEvent } from 'react'

import { Button } from '../../../components/ui/button.tsx'
import { Input } from '../../../components/ui/input.tsx'
import { Label } from '../../../components/ui/label.tsx'
import { cn } from '../../../lib/utils.ts'
import { validCustom, type PanelPeriodChoice } from './panelView.ts'

const OPTIONS = [
  { value: 'week', label: 'Semana' },
  { value: 'month', label: 'Mês' },
  { value: 'year', label: 'Ano' },
  { value: 'all', label: 'Tudo' },
  { value: 'custom', label: 'Intervalo' },
] as const

type Mode = (typeof OPTIONS)[number]['value']

const COLUMNS: Record<number, string> = { 4: 'grid-cols-4', 5: 'grid-cols-5' }

/**
 * Seletor de período dos painéis: controle segmentado feito de rádios de
 * verdade (as setas do teclado passam de um para o outro). "Intervalo" abre
 * duas datas e só vale depois de "Aplicar".
 */
export type PeriodMode = Mode

export function PeriodPicker({
  choice,
  today,
  onChange,
  modes = ['week', 'month', 'year', 'all', 'custom'],
  legend = 'Período dos painéis',
}: {
  choice: PanelPeriodChoice
  today: LocalDate
  onChange: (choice: PanelPeriodChoice) => void
  /** Quais períodos aparecem (a retrospectiva não tem semana). */
  modes?: readonly Mode[]
  legend?: string
}) {
  const name = useId()
  const [mode, setMode] = useState<Mode>(choice.preset)
  const [from, setFrom] = useState(
    choice.preset === 'custom' ? choice.from : `${today.slice(0, 7)}-01`,
  )
  const [to, setTo] = useState(choice.preset === 'custom' ? choice.to : today)
  const [error, setError] = useState<string | null>(null)

  function apply(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!validCustom(from, to, today)) {
      setError('Escolha a data inicial antes da final, até hoje.')
      return
    }
    setError(null)
    onChange({ preset: 'custom', from, to })
  }

  return (
    <div className="flex flex-col gap-3">
      <fieldset>
        <legend className="sr-only">{legend}</legend>
        <div
          className={cn(
            'grid gap-1 rounded-xl bg-muted p-1',
            COLUMNS[modes.length] ?? 'grid-cols-5',
          )}
        >
          {OPTIONS.filter((option) => modes.includes(option.value)).map((option) => {
            const checked = mode === option.value
            return (
              <label
                key={option.value}
                className={cn(
                  'flex min-h-11 cursor-pointer items-center justify-center rounded-lg px-1 text-sm font-medium transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring',
                  checked
                    ? 'bg-secondary text-secondary-foreground shadow-sm'
                    : 'text-muted-foreground [@media(hover:hover)_and_(pointer:fine)]:hover:text-foreground',
                )}
              >
                <input
                  type="radio"
                  name={name}
                  value={option.value}
                  checked={checked}
                  className="sr-only"
                  onChange={() => {
                    setMode(option.value)
                    if (option.value !== 'custom') onChange({ preset: option.value })
                  }}
                />
                {option.label}
              </label>
            )
          })}
        </div>
      </fieldset>
      {mode === 'custom' && (
        <form noValidate onSubmit={apply} className="flex flex-wrap items-end gap-3">
          <div className="flex min-w-36 flex-1 flex-col gap-1.5">
            <Label htmlFor={`${name}-de`}>De</Label>
            <Input
              id={`${name}-de`}
              type="date"
              value={from}
              max={today}
              aria-invalid={error !== null ? true : undefined}
              onChange={(e) => {
                setFrom(e.target.value)
              }}
            />
          </div>
          <div className="flex min-w-36 flex-1 flex-col gap-1.5">
            <Label htmlFor={`${name}-ate`}>Até</Label>
            <Input
              id={`${name}-ate`}
              type="date"
              value={to}
              max={today}
              aria-invalid={error !== null ? true : undefined}
              onChange={(e) => {
                setTo(e.target.value)
              }}
            />
          </div>
          <Button type="submit" variant="secondary">
            Aplicar
          </Button>
          {error !== null && (
            <p role="alert" className="basis-full text-sm font-medium text-destructive">
              {error}
            </p>
          )}
        </form>
      )}
    </div>
  )
}
