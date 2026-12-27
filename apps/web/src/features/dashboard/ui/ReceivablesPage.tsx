import {
  addDays,
  debtorKey,
  dismissedPairKey,
  isLocalDate,
  settlementSuggestions,
  sumCents,
  toLocalDate,
  type LocalDate,
  type SettlementSuggestion,
} from '@financas/core'
import { useCallback, useId, useState } from 'react'

import { Alert } from '../../../components/ui/alert.tsx'
import { Button } from '../../../components/ui/button.tsx'
import { Card, CardContent, CardHeader } from '../../../components/ui/card.tsx'
import { Input } from '../../../components/ui/input.tsx'
import { NativeSelect } from '../../../components/ui/select.tsx'
import { formatBRL, formatNumericDay, formatShortDay } from '@financas/app-data/lib/format.ts'
import { useLoad } from '@financas/app-data/lib/useLoad.ts'
import { useOnline } from '../../../lib/useOnline.ts'
import { PATHS } from '@financas/app-data/auth/domain/authStep.ts'
import {
  dismissSettlement,
  readDismissedSettlements,
} from '../../collect/session/dismissedSettlements.ts'
import { CollectPanel } from '../../collect/ui/CollectPanel.tsx'
import {
  ok,
  type LedgerErrorCode,
  type LedgerResult,
} from '@financas/app-data/ledger/domain/errors.ts'
import type { Reimbursement, Transaction } from '@financas/app-data/ledger/domain/types.ts'
import { useLedgerGateway } from '@financas/app-data/ledger/session/useLedger.ts'
import { BackLink } from '../../ledger/ui/BackLink.tsx'
import { ConfirmAction } from '../../ledger/ui/ConfirmAction.tsx'
import { LedgerError } from '../../ledger/ui/LedgerError.tsx'
import { LedgerGate } from '../../ledger/ui/LedgerGate.tsx'
import { PageHeader } from '../../ledger/ui/PageHeader.tsx'

/** Entradas dos últimos dias que podem quitar um reembolso. */
const INCOME_WINDOW_DAYS = 90
/** Recebidos mostrados para desfazer. */
const SETTLED_LIMIT = 20

interface Loaded {
  reimbursements: Reimbursement[]
  /** Gastos de origem e entradas de quitação, por id. */
  transactions: Map<string, Transaction>
  /** Entradas comuns recentes, da mais nova para a mais antiga. */
  incomes: Transaction[]
}

/**
 * O que te devem (ADR 0016): dar baixa por uma entrada já lançada (o Pix que
 * chegou) ou fora do app (dinheiro na mão), desfazer e excluir.
 */
export function ReceivablesPage() {
  return (
    <div className="flex flex-col gap-4">
      <BackLink to={PATHS.home} label="Início" />
      <PageHeader
        title="Te devem"
        description="Dê baixa quando receber. O dinheiro que volta não conta como receita."
      />
      <LedgerGate>
        <Receivables />
      </LedgerGate>
    </div>
  )
}

function Receivables() {
  const gateway = useLedgerGateway()
  const [notice, setNotice] = useState<string | null>(null)
  const [dismissed, setDismissed] = useState(readDismissedSettlements)

  const load = useCallback(async (): Promise<LedgerResult<Loaded>> => {
    const today = toLocalDate(new Date())
    const [reimbursements, recent] = await Promise.all([
      gateway.listReimbursements(),
      gateway.listTransactionsBetween(addDays(today, -INCOME_WINDOW_DAYS), addDays(today, 1)),
    ])
    if (!reimbursements.ok) return reimbursements
    if (!recent.ok) return recent
    const ids = reimbursements.value.flatMap((r) =>
      r.settledTransactionId === null
        ? [r.expenseTransactionId]
        : [r.expenseTransactionId, r.settledTransactionId],
    )
    const linked = await gateway.listTransactionsByIds(ids)
    if (!linked.ok) return linked
    return ok({
      reimbursements: reimbursements.value,
      transactions: new Map(linked.value.map((t) => [t.id, t])),
      incomes: recent.value.filter((t) => t.amountCents > 0 && t.transferId === null),
    })
  }, [gateway])
  const { result, reload } = useLoad('receivables', load)

  const done = (text: string) => {
    setNotice(text)
    reload()
  }

  if (result === null) {
    return (
      <p role="status" className="text-sm text-muted-foreground">
        Carregando…
      </p>
    )
  }
  if (!result.ok) return <LedgerError code={result.error} />

  const open = result.value.reimbursements.filter((r) => r.settledOn === null)
  const settled = result.value.reimbursements
    .filter((r) => r.settledOn !== null)
    .slice(0, SETTLED_LIMIT)

  const suggestions = settlementSuggestions(
    open.flatMap((r) => {
      const expense = result.value.transactions.get(r.expenseTransactionId)
      return expense === undefined
        ? []
        : [
            {
              id: r.id,
              debtorName: r.debtorName,
              amountCents: r.amountCents,
              expenseOn: expense.occurredOn,
            },
          ]
    }),
    result.value.incomes,
    {
      dismissed,
      usedIncomeIds: new Set(
        result.value.reimbursements.flatMap((r) =>
          r.settledTransactionId === null ? [] : [r.settledTransactionId],
        ),
      ),
    },
  )

  // Agrupa por pessoa, na ordem de quem apareceu primeiro.
  const groups = new Map<string, Reimbursement[]>()
  for (const r of open) {
    const key = debtorKey(r.debtorName)
    groups.set(key, [...(groups.get(key) ?? []), r])
  }

  return (
    <>
      {notice !== null && (
        <Alert role="status" aria-live="polite">
          {notice}
        </Alert>
      )}
      {suggestions.length > 0 && (
        <Card aria-labelledby="baixas-sugeridas">
          <CardHeader className="pb-2">
            <h2 id="baixas-sugeridas" className="text-lg font-semibold tracking-tight">
              Chegou dinheiro que parece reembolso
            </h2>
          </CardHeader>
          <ul className="flex flex-col divide-y border-t">
            {suggestions.map((s) => (
              <li key={s.incomeId} className="px-6 py-4">
                <SuggestedSettlement
                  suggestion={s}
                  income={result.value.incomes.find((t) => t.id === s.incomeId)}
                  reimbursements={open}
                  onDismiss={(pairs) => {
                    for (const pair of pairs) dismissSettlement(pair)
                    setDismissed(readDismissedSettlements())
                  }}
                  onDone={done}
                />
              </li>
            ))}
          </ul>
        </Card>
      )}
      {open.length === 0 ? (
        <Card>
          <CardContent className="pt-6">
            <p className="text-sm">
              Ninguém te deve nada agora. Para registrar, abra o gasto em Lançamentos e use “Alguém
              vai te devolver?”.
            </p>
          </CardContent>
        </Card>
      ) : (
        [...groups.values()].map((items) => (
          <Card key={debtorKey(items[0]?.debtorName ?? '')} aria-label={items[0]?.debtorName}>
            <CardHeader className="pb-2">
              <h2 className="text-lg font-semibold tracking-tight">
                {items[0]?.debtorName} · {formatBRL(sumCents(items.map((r) => r.amountCents)))}
              </h2>
            </CardHeader>
            <ul className="flex flex-col divide-y border-t">
              {items.map((r) => (
                <li key={r.id} className="px-6 py-4">
                  <OpenItem
                    reimbursement={r}
                    expense={result.value.transactions.get(r.expenseTransactionId)}
                    incomes={result.value.incomes}
                    onDone={done}
                  />
                </li>
              ))}
            </ul>
          </Card>
        ))
      )}

      {settled.length > 0 && (
        <Card aria-labelledby="recebidos">
          <CardHeader className="pb-2">
            <h2 id="recebidos" className="text-lg font-semibold tracking-tight">
              Recebidos
            </h2>
          </CardHeader>
          <ul className="flex flex-col divide-y border-t">
            {settled.map((r) => (
              <li key={r.id} className="flex items-center gap-3 px-6 py-3">
                <SettledItem
                  reimbursement={r}
                  expense={result.value.transactions.get(r.expenseTransactionId)}
                  income={
                    r.settledTransactionId === null
                      ? undefined
                      : result.value.transactions.get(r.settledTransactionId)
                  }
                  onDone={done}
                />
              </li>
            ))}
          </ul>
        </Card>
      )}
    </>
  )
}

/**
 * "É o Pix da Bia?" (ADR 0028): uma entrada do mesmo valor depois do gasto.
 * Com várias pessoas no mesmo valor, nada vem marcado: a pessoa escolhe.
 */
function SuggestedSettlement({
  suggestion,
  income,
  reimbursements,
  onDismiss,
  onDone,
}: {
  suggestion: SettlementSuggestion
  income: Transaction | undefined
  reimbursements: readonly Reimbursement[]
  onDismiss: (pairs: string[]) => void
  onDone: (notice: string) => void
}) {
  const gateway = useLedgerGateway()
  const online = useOnline()
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<LedgerErrorCode | null>(null)
  const options = suggestion.reimbursementIds.flatMap((id) => {
    const found = reimbursements.find((r) => r.id === id)
    return found === undefined ? [] : [found]
  })
  if (income === undefined || options.length === 0) return null
  const amount = formatBRL(income.amountCents)
  const when = `Entrou ${amount} em ${formatNumericDay(income.occurredOn)} (${income.description}).`
  const dismissAll = () => {
    onDismiss(options.map((r) => dismissedPairKey(r.id, income.id)))
  }

  async function settle(r: Reimbursement) {
    setPending(true)
    setError(null)
    const result = await gateway.settleReimbursement(r.id, { transactionId: income?.id ?? '' })
    setPending(false)
    if (!result.ok) {
      setError(result.error)
      return
    }
    onDone(`Baixa feita: ${r.debtorName} te pagou ${formatBRL(r.amountCents)}.`)
  }

  const [single] = options
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm break-words">
        {options.length === 1 && single !== undefined
          ? `É o Pix de ${single.debtorName}? ${when}`
          : `De quem é esse Pix de ${amount}? ${when}`}
      </p>
      <div className="flex flex-wrap gap-2">
        {options.length === 1 && single !== undefined ? (
          <Button
            type="button"
            size="sm"
            disabled={pending || !online}
            aria-label={`Sim, dar baixa com o Pix de ${amount} de ${single.debtorName}`}
            onClick={() => {
              void settle(single)
            }}
          >
            Sim, dar baixa
          </Button>
        ) : (
          options.map((r) => (
            <Button
              key={r.id}
              type="button"
              size="sm"
              variant="outline"
              disabled={pending || !online}
              aria-label={`${r.debtorName}: dar baixa com o Pix de ${amount}`}
              onClick={() => {
                void settle(r)
              }}
            >
              {r.debtorName}
            </Button>
          ))
        )}
        <Button
          type="button"
          size="sm"
          variant="ghost"
          disabled={pending}
          aria-label={`${options.length === 1 ? 'Não é' : 'Nenhum'}: o Pix de ${amount} não é reembolso`}
          onClick={dismissAll}
        >
          {options.length === 1 ? 'Não é' : 'Nenhum'}
        </Button>
      </div>
      <LedgerError code={error} />
    </div>
  )
}

function expenseText(expense: Transaction | undefined): string {
  return expense === undefined
    ? 'Gasto de origem'
    : `${expense.description} · ${formatShortDay(expense.occurredOn)}`
}

function OpenItem({
  reimbursement,
  expense,
  incomes,
  onDone,
}: {
  reimbursement: Reimbursement
  expense: Transaction | undefined
  incomes: readonly Transaction[]
  onDone: (notice: string) => void
}) {
  const gateway = useLedgerGateway()
  const online = useOnline()
  const formId = useId()
  const [settling, setSettling] = useState(false)
  const [collecting, setCollecting] = useState(false)
  const [how, setHow] = useState<'income' | 'cash'>(incomes.length > 0 ? 'income' : 'cash')
  // Sugere a primeira entrada que cobre o valor.
  const [incomeId, setIncomeId] = useState(
    incomes.find((t) => t.amountCents >= reimbursement.amountCents)?.id ?? incomes[0]?.id ?? '',
  )
  const [date, setDate] = useState<LocalDate>(toLocalDate(new Date()))
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<LedgerErrorCode | null>(null)
  const amount = formatBRL(reimbursement.amountCents)

  async function settle() {
    if (how === 'income' && incomeId === '') return
    if (how === 'cash' && !isLocalDate(date)) {
      setError('invalid_input')
      return
    }
    setPending(true)
    setError(null)
    const result = await gateway.settleReimbursement(
      reimbursement.id,
      how === 'income' ? { transactionId: incomeId } : { on: date },
    )
    setPending(false)
    if (!result.ok) {
      setError(result.error)
      return
    }
    onDone(`Baixa feita: ${reimbursement.debtorName} te pagou ${amount}.`)
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-baseline justify-between gap-4">
        <span className="min-w-0 truncate text-sm text-muted-foreground">
          {expenseText(expense)}
        </span>
        <span className="shrink-0 font-medium tabular-nums">{amount}</span>
      </div>
      {collecting ? (
        <CollectPanel
          reimbursement={reimbursement}
          expense={expense}
          onClose={() => {
            setCollecting(false)
          }}
        />
      ) : !settling ? (
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            size="sm"
            disabled={!online}
            aria-label={`Recebi ${amount} de ${reimbursement.debtorName}`}
            onClick={() => {
              setSettling(true)
            }}
          >
            Recebi
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={!online}
            aria-label={`Cobrar ${amount} de ${reimbursement.debtorName}`}
            onClick={() => {
              setCollecting(true)
            }}
          >
            Cobrar
          </Button>
          <ConfirmAction
            label="Excluir"
            accessibleLabel={`Excluir ${amount} de ${reimbursement.debtorName}`}
            question="Excluir? O valor volta a contar como seu gasto."
            confirmLabel="Excluir"
            onConfirm={async () => {
              const result = await gateway.deleteReimbursement(reimbursement.id)
              if (!result.ok) {
                setError(result.error)
                return
              }
              onDone(`${reimbursement.debtorName}: ${amount} excluído.`)
            }}
          />
        </div>
      ) : (
        <form
          className="flex flex-col gap-3 rounded-lg bg-muted p-3"
          onSubmit={(e) => {
            e.preventDefault()
            void settle()
          }}
        >
          <fieldset className="flex flex-col gap-2">
            <legend className="pb-1 text-sm font-medium">Como chegou?</legend>
            <label className="flex min-h-11 items-center gap-2 text-sm">
              <input
                type="radio"
                name={`${formId}-como`}
                checked={how === 'income'}
                disabled={incomes.length === 0}
                onChange={() => {
                  setHow('income')
                }}
                className="size-4 accent-primary"
              />
              Numa entrada já lançada (Pix, transferência)
            </label>
            <label className="flex min-h-11 items-center gap-2 text-sm">
              <input
                type="radio"
                name={`${formId}-como`}
                checked={how === 'cash'}
                onChange={() => {
                  setHow('cash')
                }}
                className="size-4 accent-primary"
              />
              Fora do app (dinheiro na mão)
            </label>
          </fieldset>
          {how === 'income' ? (
            <div className="flex flex-col gap-1.5">
              <label htmlFor={`${formId}-entrada`} className="text-sm font-medium">
                Entrada
              </label>
              <NativeSelect
                id={`${formId}-entrada`}
                value={incomeId}
                onChange={(e) => {
                  setIncomeId(e.target.value)
                }}
              >
                {incomes.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.description} · {formatShortDay(t.occurredOn)} · {formatBRL(t.amountCents)}
                  </option>
                ))}
              </NativeSelect>
            </div>
          ) : (
            <div className="flex flex-col gap-1.5">
              <label htmlFor={`${formId}-data`} className="text-sm font-medium">
                Recebido em
              </label>
              <Input
                id={`${formId}-data`}
                type="date"
                value={date}
                onChange={(e) => {
                  setDate(e.target.value)
                }}
              />
            </div>
          )}
          <LedgerError code={error} />
          <div className="flex flex-wrap gap-2">
            <Button type="submit" size="sm" disabled={pending || !online}>
              {pending ? 'Salvando…' : 'Dar baixa'}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => {
                setSettling(false)
                setError(null)
              }}
            >
              Cancelar
            </Button>
          </div>
        </form>
      )}
      {!settling && <LedgerError code={error} />}
    </div>
  )
}

function SettledItem({
  reimbursement,
  expense,
  income,
  onDone,
}: {
  reimbursement: Reimbursement
  expense: Transaction | undefined
  income: Transaction | undefined
  onDone: (notice: string) => void
}) {
  const gateway = useLedgerGateway()
  const online = useOnline()
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<LedgerErrorCode | null>(null)
  const amount = formatBRL(reimbursement.amountCents)

  return (
    <>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="truncate font-medium">
          {reimbursement.debtorName} · {amount}
        </span>
        <span className="truncate text-sm text-muted-foreground">
          {expenseText(expense)} · recebido{' '}
          {reimbursement.settledOn === null ? '' : formatNumericDay(reimbursement.settledOn)}
          {income === undefined ? ' fora do app' : ` em “${income.description}”`}
        </span>
        <LedgerError code={error} />
      </span>
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={pending || !online}
        aria-label={`Desfazer a baixa de ${amount} de ${reimbursement.debtorName}`}
        onClick={() => {
          setPending(true)
          setError(null)
          void gateway.reopenReimbursement(reimbursement.id).then((result) => {
            setPending(false)
            if (!result.ok) {
              setError(result.error)
              return
            }
            onDone(`${reimbursement.debtorName} voltou a te dever ${amount}.`)
          })
        }}
      >
        Desfazer
      </Button>
    </>
  )
}
