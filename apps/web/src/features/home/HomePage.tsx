import {
  currentStatement,
  monthName,
  monthOf,
  shiftMonth,
  sumCents,
  toLocalDate,
  type LocalDate,
} from '@financas/core'
import { ChevronRight } from 'lucide-react'
import { Fragment, useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router'

import { Button } from '../../components/ui/button.tsx'
import { Card, CardContent, CardHeader } from '../../components/ui/card.tsx'
import { formatBRL, formatShortDay } from '@financas/app-data/lib/format.ts'
import { useLoad } from '@financas/app-data/lib/useLoad.ts'
import { cn } from '../../lib/utils.ts'
import { useUnreadAlerts } from '@financas/app-data/alerts/session/unreadAlerts.ts'
import { SHARE_TEXTS } from '@financas/app-data/assistant/domain/texts.ts'
import { AskBox } from '../assistant/ui/AskBox.tsx'
import { cardStatementPath, closingPath, PATHS } from '@financas/app-data/auth/domain/authStep.ts'
import { STATUS_CHIP, STATUS_LABELS } from '@financas/app-data/card/domain/cardText.ts'
import { CLOSING_REMINDER_LAST_DAY } from '@financas/app-data/closing/session/closingData.ts'
import {
  isCardAccount,
  statementInput,
  useCardEntries,
  type CardAccount,
} from '@financas/app-data/card/session/useCardEntries.ts'
import { MonthPanel } from '../dashboard/ui/MonthPanel.tsx'
import { LEDGER_ERROR_MESSAGES } from '@financas/app-data/ledger/domain/errors.ts'
import {
  useBalances,
  useLedgerData,
  useLedgerGateway,
} from '@financas/app-data/ledger/session/useLedger.ts'
import { countToReview } from '@financas/app-data/review/leftovers.ts'
import { Balance } from '../ledger/ui/Amount.tsx'
import { LedgerGate } from '../ledger/ui/LedgerGate.tsx'
import { TransactionRow } from '../ledger/ui/TransactionRow.tsx'
import { forgetPendingShare, readPendingShare } from '../share/pendingShare.ts'

/**
 * Início: a caixa "Lance ou pergunte" (ADR 0019), os avisos novos dos vigias
 * (ADR 0009), a fila de revisão (quando há pendentes), o painel do mês (ADR 0016),
 * a fatura de cada cartão, o saldo das contas e os últimos lançamentos.
 */
export function HomePage() {
  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-3xl font-bold tracking-tight">Início</h1>
      <LedgerGate>
        <Home />
      </LedgerGate>
    </div>
  )
}

function Home() {
  const { accounts } = useLedgerData()
  const active = accounts.filter((a) => a.archivedAt === null)
  // Lançou pela caixa: o resto da tela relê (saldo, painel, recentes).
  const [version, setVersion] = useState(0)
  // Texto do compartilhar (fatia 13b): lido uma vez e apagado do storage.
  const [shared] = useState(readPendingShare)
  useEffect(() => {
    if (shared.state !== 'none') forgetPendingShare()
  }, [shared])

  if (active.length === 0) {
    return (
      <Card aria-labelledby="primeiros-passos">
        <CardHeader>
          <h2 id="primeiros-passos" className="text-lg font-semibold tracking-tight">
            Comece pelas contas
          </h2>
        </CardHeader>
        <CardContent className="flex flex-col items-start gap-4">
          <p className="text-sm">
            Cadastre onde o seu dinheiro fica (banco, cartão, carteira) com o saldo de hoje. Depois
            é só lançar gastos e receitas, ou importar o extrato do banco.
          </p>
          {shared.state === 'fresh' && <p className="text-sm">{SHARE_TEXTS.noAccounts}</p>}
          <Button asChild>
            <Link to={PATHS.accounts}>Cadastrar conta</Link>
          </Button>
        </CardContent>
      </Card>
    )
  }

  return (
    <>
      <AskBox
        shared={shared}
        onSaved={() => {
          setVersion((v) => v + 1)
        }}
      />
      <Fragment key={version}>
        <AlertsCard />
        <ClosingCard />
        <ReviewCard />
        <MonthPanel />
        <CardsCard />
        <BeforeBuyingCard />
        <RecurringCard />
        <BalancesCard />
        <RecentCard />
      </Fragment>
    </>
  )
}

/** Só aparece com aviso novo dos vigias; o texto de cada um fica na tela de avisos. */
function AlertsCard() {
  const { count } = useUnreadAlerts()
  if (count === null || count === 0) return null

  return (
    <Card aria-labelledby="avisos-novos">
      <CardHeader>
        <h2 id="avisos-novos" className="text-lg font-semibold tracking-tight">
          Avisos novos · {count.toLocaleString('pt-BR')}
        </h2>
      </CardHeader>
      <CardContent className="flex flex-col items-start gap-4">
        <p className="text-sm">
          {count === 1
            ? 'Um vigia viu algo nos seus lançamentos.'
            : `Os vigias viram ${count.toLocaleString('pt-BR')} coisas nos seus lançamentos.`}
        </p>
        <Button asChild>
          <Link to={PATHS.alerts}>Ver avisos</Link>
        </Button>
      </CardContent>
    </Card>
  )
}

/** Do dia 1 ao 10, o convite para o fechamento do mês que acabou (ADR 0028). */
function ClosingCard() {
  const today = toLocalDate(new Date())
  if (Number(today.slice(8, 10)) > CLOSING_REMINDER_LAST_DAY) return null
  return <ClosingInvite today={today} />
}

/**
 * "Fechamento feito" é derivado do que existe: a sobra anotada ou o foco do
 * mês que começou. Feito, o convite some; em erro, ele fica.
 */
function ClosingInvite({ today }: { today: LocalDate }) {
  const gateway = useLedgerGateway()
  const current = monthOf(today)
  const load = useCallback(async () => {
    const [allocation, focus] = await Promise.all([
      gateway.getGoalAllocation(current),
      gateway.getMonthFocus(current),
    ])
    return {
      ok: true as const,
      value: (allocation.ok && allocation.value !== null) || (focus.ok && focus.value !== null),
    }
  }, [gateway, current])
  const { result } = useLoad(`closing-done-${current}`, load)
  if (result === null || (result.ok && result.value)) return null
  const closed = shiftMonth(current, -1)
  const name = monthName(closed)
  return (
    <Card aria-labelledby="fechamento-do-mes">
      <CardHeader>
        <h2 id="fechamento-do-mes" className="text-lg font-semibold tracking-tight">
          Fechamento de {name}
        </h2>
      </CardHeader>
      <CardContent className="flex flex-col items-start gap-4">
        <p className="text-sm">
          Leva uns 5 minutos: três decisões para {monthName(monthOf(today))} começar no rumo.
        </p>
        <Button asChild>
          <Link to={closingPath(closed)}>Fazer o fechamento</Link>
        </Button>
      </CardContent>
    </Card>
  )
}

/** Atalho para o "Cabe no bolso?" e a geladeira de desejos (ADR 0026). */
function BeforeBuyingCard() {
  return (
    <Card aria-labelledby="antes-de-comprar">
      <CardHeader>
        <h2 id="antes-de-comprar" className="text-lg font-semibold tracking-tight">
          Antes de comprar
        </h2>
      </CardHeader>
      <CardContent className="flex flex-col items-start gap-4">
        <p className="text-sm">
          Veja se a compra cabe nas próximas faturas, ou guarde a vontade na geladeira por uns dias.
        </p>
        <Button asChild variant="outline">
          <Link to={PATHS.beforeBuying}>Cabe no bolso?</Link>
        </Button>
      </CardContent>
    </Card>
  )
}

/** Atalho para as contas que voltam e o Raio-X do dinheiro perdido (ADR 0027). */
function RecurringCard() {
  return (
    <Card aria-labelledby="contas-e-taxas">
      <CardHeader>
        <h2 id="contas-e-taxas" className="text-lg font-semibold tracking-tight">
          Contas e taxas
        </h2>
      </CardHeader>
      <CardContent className="flex flex-col items-start gap-4">
        <p className="text-sm">
          Veja o que se repete todo mês e quanto foi embora em juros e tarifas.
        </p>
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline">
            <Link to={PATHS.recurring}>Contas que voltam</Link>
          </Button>
          <Button asChild variant="outline">
            <Link to={PATHS.xray}>Raio-X</Link>
          </Button>
        </div>
      </CardContent>
    </Card>
  )
}

/** Só aparece com lançamentos importados esperando revisão (produto: revisar sempre que der). */
function ReviewCard() {
  const gateway = useLedgerGateway()
  const load = useCallback(() => countToReview(gateway), [gateway])
  const { result } = useLoad('pending-review', load)
  if (result === null || !result.ok || result.value === 0) return null
  const count = result.value

  return (
    <Card aria-labelledby="para-revisar">
      <CardHeader>
        <h2 id="para-revisar" className="text-lg font-semibold tracking-tight">
          Para revisar · {count.toLocaleString('pt-BR')}
        </h2>
      </CardHeader>
      <CardContent className="flex flex-col items-start gap-4">
        <p className="text-sm">
          {count === 1
            ? '1 lançamento importado esperando você conferir.'
            : `${count.toLocaleString('pt-BR')} lançamentos importados esperando você conferir.`}
        </p>
        <Button asChild>
          <Link to={PATHS.review}>Revisar</Link>
        </Button>
      </CardContent>
    </Card>
  )
}

/**
 * Uma linha por cartão ativo com a fatura que importa hoje: a fechada que
 * falta pagar ou, sem ela, a aberta (core, currentStatement).
 */
function CardsCard() {
  const { accounts } = useLedgerData()
  const cards = accounts.filter((a): a is CardAccount => a.archivedAt === null && isCardAccount(a))
  if (cards.length === 0) return null
  return <CardsList cards={cards} />
}

function CardsList({ cards }: { cards: readonly CardAccount[] }) {
  const { result } = useCardEntries(cards)
  const today = toLocalDate(new Date())

  return (
    <Card aria-labelledby="faturas">
      <CardHeader>
        <h2 id="faturas" className="text-lg font-semibold tracking-tight">
          {cards.length === 1 ? 'Fatura do cartão' : 'Faturas dos cartões'}
        </h2>
      </CardHeader>
      {result === null ? (
        <CardContent>
          <p role="status" className="text-sm text-muted-foreground">
            Carregando…
          </p>
        </CardContent>
      ) : !result.ok ? (
        <CardContent>
          <p className="text-sm text-muted-foreground">{LEDGER_ERROR_MESSAGES[result.error]}</p>
        </CardContent>
      ) : (
        <ul className="flex flex-col divide-y border-t pb-2">
          {cards.map((card) => {
            const statement = currentStatement(statementInput(card, result.value, today))
            const due = statement.status === 'closed' || statement.status === 'overdue'
            return (
              <li key={card.id}>
                <Link
                  to={cardStatementPath(card.id)}
                  className="flex items-center gap-3 px-4 py-3 [@media(hover:hover)_and_(pointer:fine)]:hover:bg-muted"
                >
                  <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="truncate font-medium">{card.name}</span>
                    <span className="text-sm text-muted-foreground">
                      Vence {formatShortDay(statement.dueOn)}
                      {due ? ' · falta pagar' : ''}
                    </span>
                  </span>
                  <span className="flex shrink-0 flex-col items-end gap-0.5">
                    <span className="font-medium tabular-nums">
                      {formatBRL(
                        due ? statement.remainingCents : Math.max(statement.totalCents, 0),
                      )}
                    </span>
                    <span
                      className={cn(
                        'rounded-full px-2 py-0.5 text-xs',
                        STATUS_CHIP[statement.status],
                      )}
                    >
                      {STATUS_LABELS[statement.status]}
                    </span>
                  </span>
                  <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                </Link>
              </li>
            )
          })}
        </ul>
      )}
    </Card>
  )
}

function BalancesCard() {
  const { accounts } = useLedgerData()
  const balances = useBalances()
  const active = accounts.filter((a) => a.archivedAt === null)

  return (
    <Card aria-labelledby="saldos">
      <CardHeader>
        <h2 id="saldos" className="text-sm font-medium text-muted-foreground">
          Saldo somado das contas
        </h2>
        {balances.status === 'ready' && (
          <Balance
            cents={sumCents(active.map((a) => balances.byAccount.get(a.id) ?? 0))}
            className="text-3xl font-semibold tracking-tight"
          />
        )}
      </CardHeader>
      <CardContent>
        {balances.status === 'loading' && (
          <p role="status" className="text-sm text-muted-foreground">
            Carregando…
          </p>
        )}
        {balances.status === 'error' && (
          <p className="text-sm text-muted-foreground">{LEDGER_ERROR_MESSAGES[balances.error]}</p>
        )}
        {balances.status === 'ready' && (
          <ul className="flex flex-col divide-y text-sm">
            {active.map((a) => (
              <li key={a.id} className="flex justify-between gap-4 py-2">
                <span className="truncate">{a.name}</span>
                <Balance cents={balances.byAccount.get(a.id) ?? 0} />
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  )
}

const RECENT_LIMIT = 5

function RecentCard() {
  const gateway = useLedgerGateway()
  const { accounts, categories, tags } = useLedgerData()
  const load = useCallback(
    () => gateway.listRecentTransactions(RECENT_LIMIT, toLocalDate(new Date())),
    [gateway],
  )
  const { result } = useLoad('recent', load)

  return (
    <Card aria-labelledby="recentes">
      <CardHeader className="flex-row items-baseline justify-between gap-4">
        <h2 id="recentes" className="text-lg font-semibold tracking-tight">
          Últimos lançamentos
        </h2>
        <Link
          to={PATHS.transactions}
          className="inline-flex min-h-11 items-center text-sm font-medium text-link"
        >
          Ver todos
        </Link>
      </CardHeader>
      {result === null ? (
        <CardContent>
          <p role="status" className="text-sm text-muted-foreground">
            Carregando…
          </p>
        </CardContent>
      ) : !result.ok ? (
        <CardContent>
          <p className="text-sm text-muted-foreground">{LEDGER_ERROR_MESSAGES[result.error]}</p>
        </CardContent>
      ) : result.value.length === 0 ? (
        <CardContent>
          <p className="text-sm">
            Nada lançado ainda. Use o botão Lançar para registrar o primeiro gasto.
          </p>
        </CardContent>
      ) : (
        <ul className="flex flex-col divide-y border-t pb-2">
          {result.value.map((t) => (
            <li key={t.id}>
              <TransactionRow
                transaction={t}
                accounts={accounts}
                categories={categories}
                tags={tags}
                date={formatShortDay(t.occurredOn)}
              />
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}
