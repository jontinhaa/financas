import {
  currentMonth,
  FIRST_LEDGER_MONTH,
  isLedgerMonth,
  LAST_LEDGER_MONTH,
  shiftMonth,
  type BudgetLevel,
  type Cents,
  type YearMonth,
} from '@financas/core'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { lazy, Suspense } from 'react'
import { Link, useSearchParams } from 'react-router'

import { Button } from '../../../components/ui/button.tsx'
import { Card, CardContent, CardHeader } from '../../../components/ui/card.tsx'
import { formatBRL, formatMonth } from '@financas/app-data/lib/format.ts'
import { cn } from '../../../lib/utils.ts'
import { budgetPath, homePath, PATHS } from '@financas/app-data/auth/domain/authStep.ts'
import { LEDGER_ERROR_MESSAGES } from '@financas/app-data/ledger/domain/errors.ts'
import { Balance } from '../../ledger/ui/Amount.tsx'
import type { Dashboard } from '@financas/app-data/dashboard/domain/buildDashboard.ts'
import { useMonthDashboard } from '@financas/app-data/dashboard/session/useMonthDashboard.ts'

const PaceChart = lazy(() => import('./PaceChart.tsx'))

/** Quantas categorias o comparativo mostra antes de cortar. */
const COMPARISON_LIMIT = 6

const monthsText = (n: number) => (n === 1 ? 'no último mês' : `nos últimos ${String(n)} meses`)

/**
 * Painel do mês (ADR 0016): resumo com previsão, linha de ritmo, orçamento,
 * comparativo por categoria, receitas por origem e o que te devem. Todo
 * número vem do core; aqui só se mostra.
 */
export function MonthPanel() {
  const [params] = useSearchParams()
  const asked = params.get('mes') ?? ''
  const thisMonth = currentMonth(new Date())
  const month = isLedgerMonth(asked) ? asked : thisMonth
  const state = useMonthDashboard(month)

  return (
    <>
      <Card aria-labelledby="painel-mes">
        <CardHeader className="flex-row items-center justify-between gap-2">
          <MonthStep month={month} delta={-1} />
          <h2
            id="painel-mes"
            className="text-lg font-semibold tracking-tight first-letter:uppercase"
          >
            {formatMonth(month)}
          </h2>
          <MonthStep month={month} delta={1} />
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {state.status === 'loading' && (
            <p role="status" className="text-sm text-muted-foreground">
              Carregando…
            </p>
          )}
          {state.status === 'error' && (
            <p className="text-sm text-muted-foreground">{LEDGER_ERROR_MESSAGES[state.error]}</p>
          )}
          {state.status === 'ready' && <Summary dashboard={state.dashboard} />}
          {month !== thisMonth && (
            <Link
              to={PATHS.home}
              className="inline-flex min-h-11 items-center self-start text-sm font-medium text-link"
            >
              Voltar para o mês atual
            </Link>
          )}
        </CardContent>
      </Card>
      {state.status === 'ready' && (
        <>
          <PaceCard dashboard={state.dashboard} isCurrent={month === thisMonth} />
          <BudgetCard dashboard={state.dashboard} month={month} />
          <ComparisonCard dashboard={state.dashboard} />
          <IncomeCard dashboard={state.dashboard} />
          <ReceivablesCard dashboard={state.dashboard} />
        </>
      )}
    </>
  )
}

function MonthStep({ month, delta }: { month: YearMonth; delta: -1 | 1 }) {
  const label = delta < 0 ? 'Mês anterior' : 'Mês seguinte'
  const Icon = delta < 0 ? ChevronLeft : ChevronRight
  const blocked = delta < 0 ? month <= FIRST_LEDGER_MONTH : month >= LAST_LEDGER_MONTH
  if (blocked) return <span className="size-11" />
  return (
    <Button asChild variant="ghost" size="icon" className="size-11">
      <Link to={homePath(shiftMonth(month, delta))} aria-label={label}>
        <Icon aria-hidden />
      </Link>
    </Button>
  )
}

function Summary({ dashboard }: { dashboard: Dashboard }) {
  const { forecast } = dashboard
  return (
    <>
      <dl className="grid grid-cols-2 gap-4">
        <div className="flex flex-col gap-1">
          <dt className="text-sm text-muted-foreground">Gasto</dt>
          <dd className="text-2xl font-semibold tracking-tight tabular-nums">
            {formatBRL(dashboard.spentCents)}
          </dd>
        </div>
        <div className="flex flex-col gap-1">
          <dt className="text-sm text-muted-foreground">Receita</dt>
          <dd className="text-2xl font-semibold tracking-tight tabular-nums">
            {formatBRL(dashboard.incomeCents)}
          </dd>
        </div>
      </dl>
      <p className="text-sm text-muted-foreground">
        Sem transferências e pagamentos de fatura, e sem o que alguém vai te devolver.
      </p>
      {forecast !== null && (
        <div className="flex flex-col gap-2 rounded-lg bg-secondary p-4 text-secondary-foreground">
          <p className="text-sm">Previsão de saldo no fim do mês</p>
          <Balance
            cents={forecast.forecastCents}
            className="text-2xl font-semibold tracking-tight"
          />
          <details className="text-sm">
            <summary className="min-h-11 cursor-pointer content-center font-medium">
              Como chegamos nesse número
            </summary>
            <dl className="flex flex-col gap-1 pt-1">
              <ForecastLine
                label="Saldo hoje nas contas (sem cartão)"
                cents={forecast.cashBalanceCents}
              />
              {forecast.scheduledCents !== 0 && (
                <ForecastLine
                  label="Já lançado até o fim do mês (fora do cartão)"
                  cents={forecast.scheduledCents}
                />
              )}
              <ForecastLine
                label="Faturas a pagar até o fim do mês"
                cents={-forecast.cardDueCents}
              />
              <ForecastLine
                label="Gasto que ainda deve vir (fora do cartão)"
                cents={-forecast.expectedSpendingCents}
              />
              <ForecastLine
                label="Receita que ainda deve entrar"
                cents={forecast.expectedIncomeCents}
              />
            </dl>
            <p className="pt-2 text-muted-foreground">
              {forecast.historyMonths === 0
                ? 'Ainda não tem um mês inteiro antes deste, então a previsão usa só o saldo e as faturas.'
                : `“Ainda deve vir” são as contas em aberto e o que costuma sair daqui até o fim do mês, pelo que houve ${monthsText(forecast.historyMonths)}.`}
            </p>
          </details>
        </div>
      )}
    </>
  )
}

function ForecastLine({ label, cents }: { label: string; cents: Cents }) {
  return (
    <div className="flex justify-between gap-4">
      <dt>{label}</dt>
      <dd className="shrink-0 tabular-nums">
        {cents < 0 ? `− ${formatBRL(-cents)}` : formatBRL(cents)}
      </dd>
    </div>
  )
}

function PaceCard({ dashboard, isCurrent }: { dashboard: Dashboard; isCurrent: boolean }) {
  const shown = dashboard.pace.filter((p) => p.currentCents !== null)
  const last = shown.at(-1)
  if (last === undefined || last.currentCents === null) return null
  const diff = last.averageCents === null ? null : last.currentCents - last.averageCents

  return (
    <Card aria-labelledby="ritmo">
      <CardHeader>
        <h2 id="ritmo" className="text-lg font-semibold tracking-tight">
          Ritmo de gastos
        </h2>
        <p className="text-sm">
          {isCurrent
            ? `Até o dia ${String(last.day)}, você gastou ${formatBRL(last.currentCents)}.`
            : `No mês todo, você gastou ${formatBRL(last.currentCents)}.`}{' '}
          {diff === null
            ? 'A comparação com a média aparece quando houver um mês inteiro antes deste.'
            : diff > 0
              ? `São ${formatBRL(diff)} a mais que a média ${monthsText(dashboard.historyMonths)} no mesmo dia.`
              : diff < 0
                ? `São ${formatBRL(-diff)} a menos que a média ${monthsText(dashboard.historyMonths)} no mesmo dia.`
                : `Igual à média ${monthsText(dashboard.historyMonths)} no mesmo dia.`}
        </p>
      </CardHeader>
      <CardContent className="flex flex-col gap-2">
        <Suspense fallback={<div className="h-48 md:h-56" />}>
          <PaceChart points={dashboard.pace} />
        </Suspense>
        <p aria-hidden className="flex gap-4 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-0.5 w-4 rounded-full bg-primary" />
            Este mês
          </span>
          {diff !== null && (
            <span className="inline-flex items-center gap-1.5">
              <span className="h-0 w-4 border-t-2 border-dashed border-muted-foreground" />
              Média
            </span>
          )}
        </p>
      </CardContent>
    </Card>
  )
}

const BAR_COLOR: Record<BudgetLevel, string> = {
  ok: 'bg-primary',
  warning: 'bg-warning',
  over: 'bg-destructive',
}

function budgetText(level: BudgetLevel, leftCents: Cents, percent: number): string {
  if (level === 'over') {
    return leftCents === 0 ? 'Chegou no teto.' : `Passou ${formatBRL(-leftCents)} do teto.`
  }
  if (level === 'warning') return `${String(percent)}% do teto. Restam ${formatBRL(leftCents)}.`
  return `Restam ${formatBRL(leftCents)}.`
}

function BudgetCard({ dashboard, month }: { dashboard: Dashboard; month: YearMonth }) {
  return (
    <Card aria-labelledby="orcamento">
      <CardHeader className="flex-row items-baseline justify-between gap-4">
        <h2 id="orcamento" className="text-lg font-semibold tracking-tight">
          Orçamento
        </h2>
        <Link
          to={budgetPath(month)}
          className="inline-flex min-h-11 items-center text-sm font-medium text-link"
        >
          {dashboard.budgets.length === 0 ? 'Definir tetos' : 'Ajustar tetos'}
        </Link>
      </CardHeader>
      <CardContent>
        {dashboard.budgets.length === 0 ? (
          <p className="text-sm">
            Nenhum teto neste mês. Ponha um teto nas categorias que você quer vigiar e a barra muda
            em 80% e em 100%.
          </p>
        ) : (
          <ul className="flex flex-col gap-4">
            {dashboard.budgets.map(({ item, name }) => (
              <li key={item.categoryId} className="flex flex-col gap-1.5">
                <div className="flex items-baseline justify-between gap-4 text-sm">
                  <span className="truncate font-medium">{name}</span>
                  <span className="shrink-0 tabular-nums">
                    {formatBRL(item.spentCents)} de {formatBRL(item.plannedCents)}
                  </span>
                </div>
                <div aria-hidden className="h-2 overflow-hidden rounded-full bg-muted">
                  <div
                    className={cn('h-full rounded-full', BAR_COLOR[item.level])}
                    style={{ width: `${String(Math.min(item.percent, 100))}%` }}
                  />
                </div>
                <p
                  className={cn(
                    'text-sm',
                    item.level === 'ok' ? 'text-muted-foreground' : 'font-medium',
                    item.level === 'warning' && 'text-warning',
                    item.level === 'over' && 'text-destructive',
                  )}
                >
                  {budgetText(item.level, item.leftCents, item.percent)}
                </p>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  )
}

function ComparisonCard({ dashboard }: { dashboard: Dashboard }) {
  if (dashboard.historyMonths === 0 || dashboard.comparison.length === 0) return null
  const shown = dashboard.comparison.slice(0, COMPARISON_LIMIT)
  return (
    <Card aria-labelledby="comparativo">
      <CardHeader>
        <h2 id="comparativo" className="text-lg font-semibold tracking-tight">
          Comparado com a média
        </h2>
        <p className="text-sm text-muted-foreground">
          Gasto por categoria contra a média {monthsText(dashboard.historyMonths)}.
        </p>
      </CardHeader>
      <ul className="flex flex-col divide-y border-t pb-2">
        {shown.map(({ item, name }) => (
          <li
            key={item.categoryId ?? 'sem-categoria'}
            className="flex items-center gap-3 px-6 py-3"
          >
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="truncate font-medium">{name}</span>
              <span className="text-sm text-muted-foreground">
                Média {formatBRL(item.averageCents)}
              </span>
            </span>
            <span className="flex shrink-0 flex-col items-end gap-0.5">
              <span className="font-medium tabular-nums">{formatBRL(item.currentCents)}</span>
              <span
                className={cn(
                  'text-sm tabular-nums',
                  item.diffCents > 0 ? 'text-expense' : 'text-muted-foreground',
                )}
              >
                {item.diffCents > 0
                  ? `${formatBRL(item.diffCents)} acima`
                  : item.diffCents < 0
                    ? `${formatBRL(-item.diffCents)} abaixo`
                    : 'na média'}
              </span>
            </span>
          </li>
        ))}
      </ul>
    </Card>
  )
}

function IncomeCard({ dashboard }: { dashboard: Dashboard }) {
  if (dashboard.incomeSources.length === 0) return null
  return (
    <Card aria-labelledby="receitas">
      <CardHeader>
        <h2 id="receitas" className="text-lg font-semibold tracking-tight">
          Receitas por origem
        </h2>
      </CardHeader>
      <CardContent>
        <ul className="flex flex-col divide-y text-sm">
          {dashboard.incomeSources.map((source) => (
            <li key={source.name} className="flex justify-between gap-4 py-2">
              <span className="truncate">{source.name}</span>
              <span className="shrink-0 tabular-nums">{formatBRL(source.cents)}</span>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  )
}

function ReceivablesCard({ dashboard }: { dashboard: Dashboard }) {
  const { receivables } = dashboard
  if (receivables.byDebtor.length === 0) return null
  return (
    <Card aria-labelledby="a-receber">
      <CardHeader className="flex-row items-baseline justify-between gap-4">
        <h2 id="a-receber" className="text-lg font-semibold tracking-tight">
          Te devem · {formatBRL(receivables.totalCents)}
        </h2>
        <Link
          to={PATHS.receivables}
          className="inline-flex min-h-11 items-center text-sm font-medium text-link"
        >
          Ver e dar baixa
        </Link>
      </CardHeader>
      <CardContent>
        <ul className="flex flex-col divide-y text-sm">
          {receivables.byDebtor.map((d) => (
            <li key={d.debtorName} className="flex justify-between gap-4 py-2">
              <span className="truncate">{d.debtorName}</span>
              <span className="shrink-0 tabular-nums">{formatBRL(d.owedCents)}</span>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  )
}
