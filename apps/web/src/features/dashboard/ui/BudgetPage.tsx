import {
  currentMonth,
  effectiveBudgets,
  FIRST_LEDGER_MONTH,
  isLedgerMonth,
  LAST_LEDGER_MONTH,
  MAX_AMOUNT_CENTS,
  parseBRL,
  shiftMonth,
  type Cents,
  type YearMonth,
} from '@financas/core'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useCallback, useState } from 'react'
import { Link, useSearchParams } from 'react-router'

import { Button } from '../../../components/ui/button.tsx'
import { Card } from '../../../components/ui/card.tsx'
import { Input } from '../../../components/ui/input.tsx'
import { centsToInput, formatBRL, formatMonth } from '@financas/app-data/lib/format.ts'
import { useLoad } from '@financas/app-data/lib/useLoad.ts'
import { useOnline } from '../../../lib/useOnline.ts'
import { cn } from '../../../lib/utils.ts'
import { budgetPath, homePath } from '@financas/app-data/auth/domain/authStep.ts'
import { buildCategoryTree } from '@financas/app-data/ledger/domain/categoryTree.ts'
import type { LedgerErrorCode } from '@financas/app-data/ledger/domain/errors.ts'
import type { Category } from '@financas/app-data/ledger/domain/types.ts'
import { useLedgerData, useLedgerGateway } from '@financas/app-data/ledger/session/useLedger.ts'
import { BackLink } from '../../ledger/ui/BackLink.tsx'
import { LedgerError } from '../../ledger/ui/LedgerError.tsx'
import { LedgerGate } from '../../ledger/ui/LedgerGate.tsx'
import { PageHeader } from '../../ledger/ui/PageHeader.tsx'

/**
 * Tetos do orçamento (ADR 0008 e 0016). Cada teto vale do mês escolhido em
 * diante, até mudar; zero (ou campo vazio) tira o teto dali em diante.
 */
export function BudgetPage() {
  const [params] = useSearchParams()
  const asked = params.get('mes') ?? ''
  const month = isLedgerMonth(asked) ? asked : currentMonth(new Date())

  return (
    <div className="flex flex-col gap-4">
      <BackLink to={homePath(month)} label="Início" />
      <PageHeader
        title="Orçamento"
        description="O teto vale do mês escolhido em diante, até você mudar. Campo vazio tira o teto."
      />
      <LedgerGate>
        <Budgets month={month} />
      </LedgerGate>
    </div>
  )
}

function Budgets({ month }: { month: YearMonth }) {
  const gateway = useLedgerGateway()
  const { categories } = useLedgerData()
  const load = useCallback(() => gateway.listBudgets(), [gateway])
  const { result, reload } = useLoad('budgets', load)

  // Mãe e logo abaixo as subcategorias, na ordem da tela de categorias.
  const rows = buildCategoryTree(
    categories.filter((c) => c.archivedAt === null),
    'expense',
  ).flatMap(({ category, children }) => [
    { category, depth: 0 },
    ...children.map((child) => ({ category: child, depth: 1 })),
  ])

  return (
    <>
      <div className="flex items-center justify-between gap-2">
        <MonthStep month={month} delta={-1} />
        <p className="font-medium first-letter:uppercase">A partir de {formatMonth(month)}</p>
        <MonthStep month={month} delta={1} />
      </div>
      {result === null && (
        <p role="status" className="text-sm text-muted-foreground">
          Carregando…
        </p>
      )}
      {result?.ok === false && <LedgerError code={result.error} />}
      {result?.ok === true && (
        <Card>
          <ul className="flex flex-col divide-y">
            {rows.map(({ category, depth }) => (
              <li key={category.id}>
                <BudgetRow
                  // Trocar de mês recomeça o campo com o teto que vale. Salvar não
                  // remonta a linha: o foco fica onde a pessoa estava.
                  key={month}
                  category={category}
                  depth={depth}
                  month={month}
                  plannedCents={effectiveBudgets(month, result.value).get(category.id) ?? 0}
                  onSaved={reload}
                />
              </li>
            ))}
          </ul>
        </Card>
      )}
    </>
  )
}

function MonthStep({ month, delta }: { month: YearMonth; delta: -1 | 1 }) {
  const blocked = delta < 0 ? month <= FIRST_LEDGER_MONTH : month >= LAST_LEDGER_MONTH
  if (blocked) return <span className="size-11" />
  const Icon = delta < 0 ? ChevronLeft : ChevronRight
  return (
    <Button asChild variant="ghost" size="icon">
      <Link
        to={budgetPath(shiftMonth(month, delta))}
        aria-label={delta < 0 ? 'Mês anterior' : 'Mês seguinte'}
        replace
      >
        <Icon aria-hidden />
      </Link>
    </Button>
  )
}

function BudgetRow({
  category,
  depth,
  month,
  plannedCents,
  onSaved,
}: {
  category: Category
  depth: number
  month: YearMonth
  plannedCents: Cents
  onSaved: () => void
}) {
  const gateway = useLedgerGateway()
  const online = useOnline()
  const [value, setValue] = useState(plannedCents === 0 ? '' : centsToInput(plannedCents))
  const [invalid, setInvalid] = useState(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<LedgerErrorCode | null>(null)
  const [saved, setSaved] = useState<string | null>(null)
  const inputId = `teto-${category.id}`
  const hintId = `${inputId}-dica`

  async function save() {
    const clean = value.trim()
    const cents = clean === '' ? 0 : parseBRL(clean)
    if (cents === null || cents < 0 || cents > MAX_AMOUNT_CENTS) {
      setInvalid(true)
      return
    }
    setInvalid(false)
    setError(null)
    setSaved(null)
    setPending(true)
    const result = await gateway.setBudget(category.id, month, cents)
    setPending(false)
    if (!result.ok) {
      setError(result.error)
      return
    }
    setValue(cents === 0 ? '' : centsToInput(cents))
    setSaved(
      cents === 0
        ? `${category.name} ficou sem teto a partir de ${formatMonth(month)}.`
        : `Teto de ${category.name}: ${formatBRL(cents)} a partir de ${formatMonth(month)}.`,
    )
    onSaved()
  }

  return (
    <form
      className={cn(
        'flex flex-col gap-2 px-4 py-3 sm:flex-row sm:flex-wrap sm:items-center',
        depth > 0 && 'ps-8',
      )}
      onSubmit={(e) => {
        e.preventDefault()
        void save()
      }}
    >
      <label htmlFor={inputId} className="min-w-0 flex-1 truncate font-medium">
        {category.name}
      </label>
      <div className="flex items-center gap-2">
        <Input
          id={inputId}
          inputMode="decimal"
          autoComplete="off"
          placeholder="Sem teto"
          className="w-32 text-right tabular-nums"
          value={value}
          aria-invalid={invalid || undefined}
          aria-describedby={invalid || error !== null ? hintId : undefined}
          onChange={(e) => {
            setValue(e.target.value)
            setSaved(null)
          }}
        />
        <Button type="submit" variant="outline" size="sm" disabled={pending || !online}>
          {pending ? 'Salvando…' : 'Salvar'}
        </Button>
      </div>
      {/* Retorno na própria linha: no celular, um aviso no topo ficaria fora da tela. */}
      <p role="status" className="w-full text-sm text-muted-foreground empty:hidden">
        {saved}
      </p>
      {invalid && (
        <p id={hintId} className="text-sm font-medium text-destructive">
          Valor inválido. Use só números, como 800 ou 800,00.
        </p>
      )}
      {error !== null && (
        <div id={hintId} className="w-full">
          <LedgerError code={error} />
        </div>
      )}
    </form>
  )
}
