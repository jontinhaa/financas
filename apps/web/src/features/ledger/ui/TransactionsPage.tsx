import {
  currentMonth,
  FIRST_LEDGER_MONTH,
  isLedgerMonth,
  LAST_LEDGER_MONTH,
  shiftMonth,
  summarize,
  type YearMonth,
} from '@financas/core'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useCallback } from 'react'
import { Link, useLocation, useSearchParams } from 'react-router'

import { Alert } from '../../../components/ui/alert.tsx'
import { Button } from '../../../components/ui/button.tsx'
import { Card, CardContent } from '../../../components/ui/card.tsx'
import { formatBRL, formatDay, formatMonth } from '../../../lib/format.ts'
import { useLoad } from '../../../lib/useLoad.ts'
import { PATHS, transactionsPath } from '../../auth/domain/authStep.ts'
import { groupByDay } from '../domain/groupByDay.ts'
import { useLedgerData, useLedgerGateway } from '../session/useLedger.ts'
import { LedgerError } from './LedgerError.tsx'
import { LedgerGate } from './LedgerGate.tsx'
import { PageHeader } from './PageHeader.tsx'
import { TransactionRow } from './TransactionRow.tsx'

/** Aviso deixado pela tela do formulário ao voltar para a lista. */
export interface TransactionsFlash {
  flash: 'created' | 'updated' | 'deleted'
}

const FLASH_TEXT: Record<TransactionsFlash['flash'], string> = {
  created: 'Lançamento salvo.',
  updated: 'Alterações salvas.',
  deleted: 'Lançamento excluído.',
}

function isFlash(state: unknown): state is TransactionsFlash {
  return (
    typeof state === 'object' &&
    state !== null &&
    'flash' in state &&
    typeof state.flash === 'string' &&
    state.flash in FLASH_TEXT
  )
}

export function TransactionsPage() {
  return (
    <LedgerGate>
      <Transactions />
    </LedgerGate>
  )
}

function Transactions() {
  const gateway = useLedgerGateway()
  const { accounts, categories } = useLedgerData()
  const [params] = useSearchParams()
  const location = useLocation()
  const asked = params.get('mes') ?? ''
  // Mês fora da faixa (ou inventado na URL) cai no mês corrente.
  const month = isLedgerMonth(asked) ? asked : currentMonth(new Date())

  const load = useCallback(() => gateway.listMonthTransactions(month), [gateway, month])
  const { result, reload } = useLoad(month, load)
  const flash: unknown = location.state

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Lançamentos" />

      {isFlash(flash) && <Alert>{FLASH_TEXT[flash.flash]}</Alert>}

      <nav aria-label="Mês" className="flex items-center justify-between gap-2">
        <MonthLink month={month} delta={-1} />
        <h2 className="text-lg font-semibold first-letter:uppercase" aria-live="polite">
          {formatMonth(month)}
        </h2>
        <MonthLink month={month} delta={1} />
      </nav>

      {result === null ? (
        <p role="status" className="text-sm text-muted-foreground">
          Carregando…
        </p>
      ) : !result.ok ? (
        <div className="flex flex-col items-start gap-3">
          <LedgerError code={result.error} />
          <Button variant="outline" onClick={reload}>
            Tentar de novo
          </Button>
        </div>
      ) : (
        <>
          <MonthSummary amounts={result.value.map((t) => t.amountCents)} />
          {result.value.length === 0 ? (
            <Card>
              <CardContent className="flex flex-col items-start gap-3 pt-6">
                <p className="text-sm">Nenhum lançamento em {formatMonth(month)}.</p>
                <Button asChild variant="outline">
                  <Link to={PATHS.newTransaction}>Lançar agora</Link>
                </Button>
              </CardContent>
            </Card>
          ) : (
            groupByDay(result.value).map((group) => (
              <section key={group.date} aria-labelledby={`dia-${group.date}`}>
                <h3
                  id={`dia-${group.date}`}
                  className="mb-2 text-sm font-medium text-muted-foreground first-letter:uppercase"
                >
                  {formatDay(group.date)}
                </h3>
                <Card>
                  <ul className="flex flex-col divide-y">
                    {group.items.map((t) => (
                      <li key={t.id}>
                        <TransactionRow
                          transaction={t}
                          accounts={accounts}
                          categories={categories}
                        />
                      </li>
                    ))}
                  </ul>
                </Card>
              </section>
            ))
          )}
        </>
      )}
    </div>
  )
}

/** Seta para o mês vizinho; nas pontas da faixa, só o espaço dela. */
function MonthLink({ month, delta }: { month: YearMonth; delta: -1 | 1 }) {
  const edge = delta < 0 ? FIRST_LEDGER_MONTH : LAST_LEDGER_MONTH
  if (month === edge) return <span aria-hidden className="size-11" />
  const Icon = delta < 0 ? ChevronLeft : ChevronRight
  return (
    <Button asChild variant="ghost" size="icon">
      <Link
        to={transactionsPath(shiftMonth(month, delta))}
        aria-label={delta < 0 ? 'Mês anterior' : 'Próximo mês'}
      >
        <Icon aria-hidden />
      </Link>
    </Button>
  )
}

/**
 * Entradas, saídas e resultado. No celular, uma linha para cada (valores de
 * milhar não cabem em três colunas de 360 px); a partir de sm, três colunas.
 */
function MonthSummary({ amounts }: { amounts: readonly number[] }) {
  const { incomeCents, expenseCents, netCents } = summarize(amounts)
  return (
    <Card>
      <dl className="grid grid-cols-1 divide-y sm:grid-cols-3 sm:divide-x sm:divide-y-0 sm:text-center">
        <div className={SUMMARY_ITEM}>
          <dt className={SUMMARY_LABEL}>Entradas</dt>
          <dd className="font-semibold text-income tabular-nums">{formatBRL(incomeCents)}</dd>
        </div>
        <div className={SUMMARY_ITEM}>
          <dt className={SUMMARY_LABEL}>Saídas</dt>
          <dd className="font-semibold text-expense tabular-nums">{formatBRL(expenseCents)}</dd>
        </div>
        <div className={SUMMARY_ITEM}>
          <dt className={SUMMARY_LABEL}>Resultado</dt>
          <dd
            className={
              netCents < 0
                ? 'font-semibold text-expense tabular-nums'
                : 'font-semibold tabular-nums'
            }
          >
            {formatBRL(netCents)}
          </dd>
        </div>
      </dl>
    </Card>
  )
}

const SUMMARY_ITEM =
  'flex items-baseline justify-between gap-4 px-4 py-3 sm:flex-col sm:items-center sm:justify-start sm:gap-1 sm:p-4'
const SUMMARY_LABEL = 'text-sm text-muted-foreground sm:text-xs'
