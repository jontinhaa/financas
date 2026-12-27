import {
  currentMonth,
  FIRST_LEDGER_MONTH,
  isLedgerMonth,
  LAST_LEDGER_MONTH,
  shiftMonth,
  summarizeLedger,
  type YearMonth,
} from '@financas/core'
import { ChevronLeft, ChevronRight, Shapes, Upload } from 'lucide-react'
import { useCallback, useId } from 'react'
import { Link, useLocation, useSearchParams } from 'react-router'

import { Alert } from '../../../components/ui/alert.tsx'
import { Button } from '../../../components/ui/button.tsx'
import { Card, CardContent } from '../../../components/ui/card.tsx'
import { NativeSelect } from '../../../components/ui/select.tsx'
import { formatBRL, formatDay, formatMonth } from '@financas/app-data/lib/format.ts'
import { useLoad } from '@financas/app-data/lib/useLoad.ts'
import { PATHS, transactionsPath } from '@financas/app-data/auth/domain/authStep.ts'
import { groupByDay } from '@financas/app-data/ledger/domain/groupByDay.ts'
import { useLedgerData, useLedgerGateway } from '@financas/app-data/ledger/session/useLedger.ts'
import { LedgerError } from './LedgerError.tsx'
import { LedgerGate } from './LedgerGate.tsx'
import { PageHeader } from './PageHeader.tsx'
import { TransactionRow } from './TransactionRow.tsx'

/** Aviso deixado pela tela do formulário ao voltar para a lista. */
export interface TransactionsFlash {
  flash:
    | 'created'
    | 'created_installments'
    | 'created_without_tags'
    | 'updated'
    | 'deleted'
    | 'deleted_installments'
}

const FLASH_TEXT: Record<TransactionsFlash['flash'], string> = {
  created: 'Lançamento salvo.',
  created_installments:
    'Compra parcelada salva. Cada parcela aparece no mês dela e na fatura do cartão.',
  created_without_tags:
    'Lançamento salvo, mas as tags não entraram. Abra o lançamento e ponha de novo.',
  updated: 'Alterações salvas.',
  deleted: 'Lançamento excluído.',
  deleted_installments: 'Compra parcelada excluída, com todas as parcelas.',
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
  const { accounts, categories, tags } = useLedgerData()
  const [params, setParams] = useSearchParams()
  const location = useLocation()
  const tagSelectId = useId()
  const asked = params.get('mes') ?? ''
  // Mês fora da faixa (ou inventado na URL) cai no mês corrente.
  const month = isLedgerMonth(asked) ? asked : currentMonth(new Date())
  // Tag que não existe (apagada, ou inventada na URL) vale como "todas".
  const askedTag = params.get('tag') ?? ''
  const tagId = tags.some((t) => t.id === askedTag) ? askedTag : ''

  const load = useCallback(() => gateway.listMonthTransactions(month), [gateway, month])
  const { result, reload } = useLoad(month, load)
  const flash: unknown = location.state
  const shown =
    result?.ok === true ? result.value.filter((t) => tagId === '' || t.tagIds.includes(tagId)) : []

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Lançamentos"
        action={
          <div className="flex flex-wrap justify-end gap-2">
            <Button asChild variant="outline" size="sm">
              <Link to={PATHS.categories}>
                <Shapes aria-hidden />
                Categorias
              </Link>
            </Button>
            <Button asChild variant="outline" size="sm">
              <Link to={PATHS.importStatement}>
                <Upload aria-hidden />
                Importar extrato
              </Link>
            </Button>
          </div>
        }
      />

      {isFlash(flash) && <Alert>{FLASH_TEXT[flash.flash]}</Alert>}

      {tags.length > 0 && (
        <div className="flex flex-col gap-1.5">
          <label htmlFor={tagSelectId} className="text-sm font-medium">
            Tag
          </label>
          <NativeSelect
            id={tagSelectId}
            value={tagId}
            onChange={(e) => {
              const next = new URLSearchParams(params)
              if (e.target.value === '') next.delete('tag')
              else next.set('tag', e.target.value)
              setParams(next, { replace: true })
            }}
          >
            <option value="">Todas as tags</option>
            {tags.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </NativeSelect>
        </div>
      )}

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
          <MonthSummary rows={shown} />
          {shown.length === 0 ? (
            <Card>
              <CardContent className="flex flex-col items-start gap-3 pt-6">
                <p className="text-sm">
                  {tagId === ''
                    ? `Nenhum lançamento em ${formatMonth(month)}.`
                    : `Nenhum lançamento com essa tag em ${formatMonth(month)}.`}
                </p>
                <Button asChild variant="outline">
                  <Link to={PATHS.newTransaction}>Lançar agora</Link>
                </Button>
              </CardContent>
            </Card>
          ) : (
            groupByDay(shown).map((group) => (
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
                          tags={tags}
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
 * Entradas, saídas e resultado, sem as transferências (pagar a fatura não é
 * gasto de novo, ADR 0015). No celular, uma linha para cada (valores de
 * milhar não cabem em três colunas de 360 px); a partir de sm, três colunas.
 */
function MonthSummary({
  rows,
}: {
  rows: readonly { amountCents: number; transferId: string | null }[]
}) {
  const { incomeCents, expenseCents, netCents } = summarizeLedger(rows)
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
