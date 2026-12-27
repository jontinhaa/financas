import {
  currentStatement,
  FIRST_LEDGER_MONTH,
  isLedgerMonth,
  LAST_LEDGER_MONTH,
  shiftMonth,
  statementFor,
  statementOf,
  toLocalDate,
  type StatementSummary,
  type YearMonth,
} from '@financas/core'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useCallback, useId, useRef, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router'

import { FormField } from '../../../components/form-field.tsx'
import { MoneyInput } from '../../../components/money-input.tsx'
import { Alert } from '../../../components/ui/alert.tsx'
import { Button } from '../../../components/ui/button.tsx'
import { Card, CardContent, CardHeader } from '../../../components/ui/card.tsx'
import { Input } from '../../../components/ui/input.tsx'
import { NativeSelect } from '../../../components/ui/select.tsx'
import { centsToInput, formatBRL, formatShortDay } from '@financas/app-data/lib/format.ts'
import { formValues, useSubmitForm } from '../../../lib/form.ts'
import { useOnline } from '../../../lib/useOnline.ts'
import { cn } from '../../../lib/utils.ts'
import { cardStatementPath, PATHS } from '@financas/app-data/auth/domain/authStep.ts'
import type { LedgerErrorCode } from '@financas/app-data/ledger/domain/errors.ts'
import type { Transaction } from '@financas/app-data/ledger/domain/types.ts'
import { useLedgerData, useLedgerGateway } from '@financas/app-data/ledger/session/useLedger.ts'
import { BackLink } from '../../ledger/ui/BackLink.tsx'
import { LedgerError } from '../../ledger/ui/LedgerError.tsx'
import { LedgerGate } from '../../ledger/ui/LedgerGate.tsx'
import { TransactionRow } from '../../ledger/ui/TransactionRow.tsx'
import {
  STATUS_CHIP,
  STATUS_LABELS,
  statementSentence,
  statementTitle,
} from '@financas/app-data/card/domain/cardText.ts'
import { payFormSchema } from '@financas/app-data/card/domain/schemas.ts'
import {
  cardBalance,
  isCardAccount,
  statementInput,
  useCardEntries,
  type CardAccount,
} from '@financas/app-data/card/session/useCardEntries.ts'
import { LimitBar } from './LimitBar.tsx'

export function CardStatementPage() {
  return (
    <div className="flex flex-col gap-4">
      <BackLink to={PATHS.accounts} label="Contas" />
      <LedgerGate>
        <CardStatementGate />
      </LedgerGate>
    </div>
  )
}

function CardStatementGate() {
  const { id = '' } = useParams()
  const { accounts } = useLedgerData()
  const account = accounts.find((a) => a.id === id)

  if (account === undefined || !isCardAccount(account)) {
    return (
      <>
        <h1 className="text-3xl font-bold tracking-tight">Fatura</h1>
        <Card>
          <CardContent className="flex flex-col items-start gap-3 pt-6">
            <p className="text-sm">
              Esse cartão não existe mais, ou a conta não é de cartão de crédito. Volte para as
              contas e escolha o cartão.
            </p>
            <Button asChild variant="outline">
              <Link to={PATHS.accounts}>Ver contas</Link>
            </Button>
          </CardContent>
        </Card>
      </>
    )
  }
  // A key remonta a tela ao trocar de cartão: o formulário de pagamento não
  // fica aberto com o valor do cartão anterior.
  return <CardStatement key={account.id} card={account} />
}

type Notice = { kind: 'paid'; text: string } | null

function CardStatement({ card }: { card: CardAccount }) {
  const [params, setParams] = useSearchParams()
  const { result, reload } = useCardEntries([card])
  const [paying, setPaying] = useState(false)
  const [notice, setNotice] = useState<Notice>(null)
  // Ao cancelar o pagamento, o foco volta ao botão que abriu o formulário.
  const [focusPay, setFocusPay] = useState(false)
  const today = toLocalDate(new Date())
  /** O aviso aparece no lugar do formulário: o foco vai para ele, não para o topo. */
  const focusNotice = useCallback((el: HTMLDivElement | null) => {
    el?.focus()
  }, [])

  const header = (
    <div className="flex flex-col gap-1">
      <h1 className="text-3xl font-bold tracking-tight">{card.name}</h1>
      <p className="text-sm text-muted-foreground">
        Fecha dia {card.card.closingDay} · vence dia {card.card.dueDay}
      </p>
    </div>
  )

  if (result === null) {
    return (
      <>
        {header}
        <p role="status" className="text-sm text-muted-foreground">
          Carregando…
        </p>
      </>
    )
  }
  if (!result.ok) {
    return (
      <>
        {header}
        <div className="flex flex-col items-start gap-3">
          <LedgerError code={result.error} />
          <Button variant="outline" onClick={reload}>
            Tentar de novo
          </Button>
        </div>
      </>
    )
  }

  const transactions = result.value
  const input = statementInput(card, transactions, today)
  const asked = params.get('mes') ?? ''
  // Mês fora da faixa (ou inventado na URL) cai na fatura que importa hoje.
  const month = isLedgerMonth(asked) ? asked : currentStatement(input).month
  const statement = statementFor(month, input)
  const items = transactions.filter((t) => statementOf(t.occurredOn, card.card).month === month)

  return (
    <>
      {header}
      {notice !== null && (
        <Alert ref={focusNotice} tabIndex={-1} className="focus:outline-none">
          {notice.text}
        </Alert>
      )}

      <nav aria-label="Fatura" className="flex items-center justify-between gap-2">
        <StatementLink cardId={card.id} month={month} delta={-1} />
        <h2 className="text-center text-lg font-semibold" aria-live="polite">
          {statementTitle(month)}
        </h2>
        <StatementLink cardId={card.id} month={month} delta={1} />
      </nav>

      <StatementCard
        statement={statement}
        focusPay={focusPay}
        onPay={
          statement.remainingCents > 0 && !paying
            ? () => {
                setPaying(true)
                setFocusPay(false)
                setNotice(null)
              }
            : undefined
        }
      />

      {paying && (
        <PayForm
          card={card}
          suggestedCents={statement.remainingCents}
          today={today}
          onCancel={() => {
            setPaying(false)
            setFocusPay(true)
          }}
          onPaid={(text) => {
            setPaying(false)
            setNotice({ kind: 'paid', text })
            // Fica na fatura que acabou de pagar: sem o mês na URL, a tela
            // pularia para a próxima que importa.
            setParams({ mes: month }, { replace: true })
            reload()
          }}
        />
      )}

      {card.card.limitCents !== null && (
        <Card>
          <CardContent className="pt-6">
            <LimitBar
              limitCents={card.card.limitCents}
              balanceCents={cardBalance(card, transactions)}
            />
            <p className="mt-3 text-sm">
              Pensando numa compra?{' '}
              <Link to={PATHS.beforeBuying} className="underline underline-offset-4">
                Veja se cabe nas próximas faturas
              </Link>
            </p>
          </CardContent>
        </Card>
      )}

      <StatementItems items={items} />
    </>
  )
}

/** Seta para a fatura vizinha; nas pontas da faixa, só o espaço dela. */
function StatementLink({
  cardId,
  month,
  delta,
}: {
  cardId: string
  month: YearMonth
  delta: -1 | 1
}) {
  const edge = delta < 0 ? FIRST_LEDGER_MONTH : LAST_LEDGER_MONTH
  if (month === edge) return <span aria-hidden className="size-11" />
  const Icon = delta < 0 ? ChevronLeft : ChevronRight
  return (
    <Button asChild variant="ghost" size="icon">
      <Link
        to={cardStatementPath(cardId, shiftMonth(month, delta))}
        aria-label={delta < 0 ? 'Fatura anterior' : 'Próxima fatura'}
      >
        <Icon aria-hidden />
      </Link>
    </Button>
  )
}

function StatementCard({
  statement,
  focusPay,
  onPay,
}: {
  statement: StatementSummary
  focusPay: boolean
  onPay: (() => void) | undefined
}) {
  const titleId = useId()
  const payRef = useCallback(
    (el: HTMLButtonElement | null) => {
      if (focusPay) el?.focus()
    },
    [focusPay],
  )
  return (
    <Card aria-labelledby={titleId}>
      <CardHeader className="gap-2">
        <div className="flex items-center justify-between gap-4">
          <h3 id={titleId} className="text-sm font-medium text-muted-foreground">
            Total da fatura
          </h3>
          <span className={cn('rounded-full px-2 py-0.5 text-xs', STATUS_CHIP[statement.status])}>
            {STATUS_LABELS[statement.status]}
          </span>
        </div>
        <p className="text-3xl font-semibold tracking-tight tabular-nums">
          {formatBRL(Math.max(statement.totalCents, 0))}
        </p>
        <p className="text-sm">{statementSentence(statement)}</p>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <dl className="grid grid-cols-1 gap-2 text-sm sm:grid-cols-3">
          <div className="flex justify-between gap-4 sm:flex-col sm:justify-start">
            <dt className="text-muted-foreground">Vencimento</dt>
            <dd className="font-medium">{formatShortDay(statement.dueOn)}</dd>
          </div>
          <div className="flex justify-between gap-4 sm:flex-col sm:justify-start">
            <dt className="text-muted-foreground">Pago</dt>
            <dd className="font-medium tabular-nums">{formatBRL(statement.paidCents)}</dd>
          </div>
          <div className="flex justify-between gap-4 sm:flex-col sm:justify-start">
            <dt className="text-muted-foreground">Falta pagar</dt>
            <dd className="font-semibold tabular-nums">{formatBRL(statement.remainingCents)}</dd>
          </div>
        </dl>
        {statement.totalCents < 0 && (
          <p className="text-sm text-muted-foreground">
            Os estornos passaram das compras: sobra um crédito de {formatBRL(-statement.totalCents)}
            , que abate a próxima fatura.
          </p>
        )}
        {onPay !== undefined && (
          <div>
            <Button ref={payRef} type="button" onClick={onPay}>
              Pagar fatura
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  )
}

function PayForm({
  card,
  suggestedCents,
  today,
  onCancel,
  onPaid,
}: {
  card: CardAccount
  suggestedCents: number
  today: string
  onCancel: () => void
  onPaid: (text: string) => void
}) {
  const gateway = useLedgerGateway()
  const { accounts } = useLedgerData()
  const online = useOnline()
  const formRef = useRef<HTMLFormElement>(null)
  const titleId = useId()
  // O botão "Pagar fatura" some ao abrir o formulário: o foco vem para o título dele.
  const focusTitle = useCallback((el: HTMLHeadingElement | null) => {
    el?.focus()
  }, [])
  const sources = accounts.filter((a) => a.archivedAt === null && a.kind !== 'credit_card')
  const form = useSubmitForm<typeof payFormSchema, LedgerErrorCode>(
    payFormSchema,
    async (v) => {
      const result = await gateway.createTransfer({
        fromAccountId: v.fromAccountId,
        toAccountId: card.id,
        amountCents: v.amountCents,
        occurredOn: v.occurredOn,
        description: `Pagamento da fatura ${card.name}`,
      })
      if (result.ok) {
        const from = sources.find((a) => a.id === v.fromAccountId)?.name ?? 'a conta'
        onPaid(`Pagamento de ${formatBRL(v.amountCents)} registrado: saiu de ${from}.`)
      }
      return result
    },
    formRef,
  )

  return (
    <Card aria-labelledby={titleId}>
      <CardHeader>
        <h3
          ref={focusTitle}
          id={titleId}
          tabIndex={-1}
          className="text-lg font-semibold tracking-tight focus:outline-none"
        >
          Pagar fatura
        </h3>
      </CardHeader>
      <CardContent>
        {sources.length === 0 ? (
          <div className="flex flex-col items-start gap-3">
            <p className="text-sm">
              Cadastre a conta de onde sai o pagamento (a conta corrente, por exemplo).
            </p>
            <div className="flex flex-wrap gap-2">
              <Button asChild variant="outline">
                <Link to={PATHS.accounts}>Cadastrar conta</Link>
              </Button>
              <Button type="button" variant="ghost" onClick={onCancel}>
                Cancelar
              </Button>
            </div>
          </div>
        ) : (
          <form
            ref={formRef}
            noValidate
            className="flex flex-col gap-4"
            onSubmit={(e) => {
              e.preventDefault()
              void form.submit(formValues(e.currentTarget))
            }}
          >
            <LedgerError code={form.formError} />
            <p className="text-sm text-muted-foreground">
              Vira uma transferência: sai da conta e entra no cartão, sem contar como gasto (as
              compras já contaram).
            </p>
            <FormField label="Sai da conta" error={form.errors.fromAccountId}>
              {(control) => (
                <NativeSelect {...control} name="fromAccountId" defaultValue={sources[0]?.id}>
                  {sources.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </NativeSelect>
              )}
            </FormField>
            <FormField label="Valor" error={form.errors.amount}>
              {(control) => (
                <MoneyInput
                  {...control}
                  name="amount"
                  placeholder="0,00"
                  defaultValue={suggestedCents > 0 ? centsToInput(suggestedCents) : ''}
                />
              )}
            </FormField>
            <FormField label="Data do pagamento" error={form.errors.occurredOn}>
              {(control) => (
                <Input {...control} type="date" name="occurredOn" defaultValue={today} />
              )}
            </FormField>
            <div className="flex flex-wrap gap-2">
              <Button type="submit" disabled={form.pending || !online}>
                {form.pending ? 'Registrando…' : 'Registrar pagamento'}
              </Button>
              <Button type="button" variant="ghost" onClick={onCancel}>
                Cancelar
              </Button>
            </div>
          </form>
        )}
      </CardContent>
    </Card>
  )
}

function StatementItems({ items }: { items: readonly Transaction[] }) {
  const { accounts, categories, tags } = useLedgerData()
  const titleId = useId()
  return (
    <section aria-labelledby={titleId} className="flex flex-col gap-2">
      <h2 id={titleId} className="text-sm font-medium text-muted-foreground">
        Lançamentos da fatura
      </h2>
      {items.length === 0 ? (
        <Card>
          <CardContent className="pt-6">
            <p className="text-sm">Nenhum lançamento nesta fatura.</p>
          </CardContent>
        </Card>
      ) : (
        <Card>
          <ul className="flex flex-col divide-y">
            {items.map((t) => (
              <li key={t.id}>
                <TransactionRow
                  transaction={t}
                  accounts={accounts}
                  categories={categories}
                  tags={tags}
                  date={formatShortDay(t.occurredOn)}
                  hideAccount
                />
              </li>
            ))}
          </ul>
        </Card>
      )}
    </section>
  )
}
