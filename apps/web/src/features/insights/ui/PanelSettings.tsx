import { parseBRL, type InsightsInput } from '@financas/core'
import { ChevronDown } from 'lucide-react'
import { useId, useState, type SubmitEvent } from 'react'

import { FormField } from '../../../components/form-field.tsx'
import { MoneyInput } from '../../../components/money-input.tsx'
import { Button } from '../../../components/ui/button.tsx'
import { Card } from '../../../components/ui/card.tsx'
import { Checkbox } from '../../../components/ui/checkbox.tsx'
import { Input } from '../../../components/ui/input.tsx'
import { Label } from '../../../components/ui/label.tsx'
import { centsToInput, formatBRL } from '@financas/app-data/lib/format.ts'
import { cn } from '../../../lib/utils.ts'
import {
  MAX_SAVINGS_RATE_BASIS_POINTS,
  MAX_SMALL_EXPENSE_CENTS,
} from '@financas/app-data/insights/domain/insightSettings.ts'
import { resetInsightSettings, saveInsightSettings } from '../session/insightSettingsStorage.ts'
import { formatRate, rateToInput } from './panelView.ts'

/**
 * "Ajustes dos painéis" (ADR 0035 e 0036): o que conta como salário, até
 * quanto é gastinho e a taxa do "se tivesse guardado". Fica só neste
 * aparelho; salvar recalcula os cartões na hora.
 */
export function PanelSettings({ input }: { input: InsightsInput }) {
  const [open, setOpen] = useState(false)
  // Fica aqui em cima: salvar muda os ajustes e o formulário monta de novo.
  const [notice, setNotice] = useState<string | null>(null)
  const contentId = useId()
  return (
    <Card aria-labelledby={`${contentId}-titulo`} className="p-0">
      <h2 id={`${contentId}-titulo`} className="m-0">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={contentId}
          onClick={() => {
            setOpen((v) => !v)
          }}
          className="flex min-h-14 w-full items-center justify-between gap-3 rounded-2xl px-5 text-left text-base font-semibold outline-none focus-visible:ring-2 focus-visible:ring-ring md:px-6"
        >
          Ajustes dos painéis
          <ChevronDown
            aria-hidden
            className={cn('size-5 text-muted-foreground', open && 'rotate-180')}
          />
        </button>
      </h2>
      <div id={contentId} hidden={!open} className="px-5 pb-5 md:px-6 md:pb-6">
        {open && <SettingsForm key={settingsKey(input)} input={input} onNotice={setNotice} />}
        {/* Fora do formulário, que monta de novo ao salvar: o aviso continua sendo lido. */}
        <p role="status" className="pt-3 text-sm text-muted-foreground empty:hidden">
          {open ? notice : null}
        </p>
      </div>
    </Card>
  )
}

function settingsKey(input: InsightsInput): string {
  const s = input.settings
  return [
    s.salaryCategoryIds.join(','),
    s.smallExpenseMaxCents,
    s.savingsYearlyRateBasisPoints,
  ].join('|')
}

function SettingsForm({
  input,
  onNotice: setNotice,
}: {
  input: InsightsInput
  onNotice: (text: string | null) => void
}) {
  const { settings } = input
  const incomeCategories = input.categories.filter((c) => c.kind === 'income')
  const [salary, setSalary] = useState<string[]>([...settings.salaryCategoryIds])
  const [small, setSmall] = useState(centsToInput(settings.smallExpenseMaxCents))
  const [rate, setRate] = useState(rateToInput(settings.savingsYearlyRateBasisPoints))
  const [errors, setErrors] = useState<{ small?: string; rate?: string }>({})

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    const smallCents = parseBRL(small)
    const rateBasis = parseBRL(rate.replace('%', ''))
    const next: { small?: string; rate?: string } = {}
    if (smallCents === null || smallCents < 1 || smallCents > MAX_SMALL_EXPENSE_CENTS) {
      next.small = `Digite um valor entre R$ 0,01 e ${formatBRL(MAX_SMALL_EXPENSE_CENTS)}.`
    }
    if (rateBasis === null || rateBasis < 0 || rateBasis > MAX_SAVINGS_RATE_BASIS_POINTS) {
      next.rate = 'Digite uma taxa entre 0 e 100, como 14,50.'
    }
    setErrors(next)
    if (
      smallCents === null ||
      rateBasis === null ||
      next.small !== undefined ||
      next.rate !== undefined
    ) {
      setNotice(null)
      return
    }
    saveInsightSettings({
      salaryCategoryIds: salary,
      smallExpenseMaxCents: smallCents,
      savingsYearlyRateBasisPoints: rateBasis,
    })
    setNotice(
      `Ajustes salvos. Gastinho até ${formatBRL(smallCents)}, taxa de ${formatRate(rateBasis)} ao ano.`,
    )
  }

  return (
    <form noValidate onSubmit={submit} className="flex flex-col gap-5 pt-1">
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-sm font-medium">O que conta como salário</legend>
        {incomeCategories.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nenhuma categoria de receita cadastrada.</p>
        ) : (
          incomeCategories.map((c) => {
            const id = `salario-${c.id}`
            return (
              <div key={c.id} className="flex min-h-11 items-center gap-3">
                <Checkbox
                  id={id}
                  className="mt-0"
                  checked={salary.includes(c.id)}
                  onCheckedChange={(checked) => {
                    setSalary((list) =>
                      checked === true ? [...list, c.id] : list.filter((x) => x !== c.id),
                    )
                  }}
                />
                <Label htmlFor={id} className="font-normal">
                  {c.name}
                </Label>
              </div>
            )
          })
        )}
      </fieldset>
      <FormField
        label="Gastinho é até"
        hint="Os gastos até esse valor entram no cartão Gastinhos."
        error={errors.small}
      >
        {(control) => (
          <MoneyInput
            {...control}
            value={small}
            onChange={(e) => {
              setSmall(e.target.value)
            }}
          />
        )}
      </FormField>
      <FormField
        label="Taxa do “se tivesse guardado”, ao ano"
        hint="O padrão é 14,50% ao ano. Troque pela taxa que quiser, como a do seu investimento."
        error={errors.rate}
      >
        {(control) => (
          <div className="relative">
            <Input
              {...control}
              type="text"
              inputMode="decimal"
              autoComplete="off"
              className="pr-10 tabular-nums"
              value={rate}
              onChange={(e) => {
                setRate(e.target.value)
              }}
            />
            <span
              aria-hidden
              className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-base text-muted-foreground"
            >
              %
            </span>
          </div>
        )}
      </FormField>
      <div className="flex flex-wrap gap-3">
        <Button type="submit">Salvar ajustes</Button>
        <Button
          type="button"
          variant="ghost"
          onClick={() => {
            resetInsightSettings()
            setNotice('Ajustes de volta ao padrão.')
          }}
        >
          Voltar ao padrão
        </Button>
      </div>
    </form>
  )
}
