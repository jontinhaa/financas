import { sumCents } from '@financas/core'
import { useCallback } from 'react'
import { Link } from 'react-router'

import { Button } from '../../components/ui/button.tsx'
import { Card, CardContent, CardHeader } from '../../components/ui/card.tsx'
import { formatShortDay } from '../../lib/format.ts'
import { useLoad } from '../../lib/useLoad.ts'
import { PATHS } from '../auth/domain/authStep.ts'
import { LEDGER_ERROR_MESSAGES } from '../ledger/domain/errors.ts'
import { useBalances, useLedgerData, useLedgerGateway } from '../ledger/session/useLedger.ts'
import { Balance } from '../ledger/ui/Amount.tsx'
import { LedgerGate } from '../ledger/ui/LedgerGate.tsx'
import { TransactionRow } from '../ledger/ui/TransactionRow.tsx'

/**
 * Início provisório: a fila de revisão (quando há pendentes), o saldo das
 * contas e os últimos lançamentos. O painel do mês (fatia 6) entra depois.
 */
export function HomePage() {
  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-semibold tracking-tight">Início</h1>
      <LedgerGate>
        <Home />
      </LedgerGate>
    </div>
  )
}

function Home() {
  const { accounts } = useLedgerData()
  const active = accounts.filter((a) => a.archivedAt === null)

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
          <Button asChild>
            <Link to={PATHS.accounts}>Cadastrar conta</Link>
          </Button>
        </CardContent>
      </Card>
    )
  }

  return (
    <>
      <ReviewCard />
      <BalancesCard />
      <RecentCard />
    </>
  )
}

/** Só aparece com lançamentos importados esperando revisão (produto: revisar sempre que der). */
function ReviewCard() {
  const gateway = useLedgerGateway()
  const load = useCallback(() => gateway.countPendingReview(), [gateway])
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
            ? '1 lançamento importado esperando você conferir a categoria.'
            : `${count.toLocaleString('pt-BR')} lançamentos importados esperando você conferir a categoria.`}
        </p>
        <Button asChild>
          <Link to={PATHS.review}>Revisar</Link>
        </Button>
      </CardContent>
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
  const load = useCallback(() => gateway.listRecentTransactions(RECENT_LIMIT), [gateway])
  const { result } = useLoad('recent', load)

  return (
    <Card aria-labelledby="recentes">
      <CardHeader className="flex-row items-baseline justify-between gap-4">
        <h2 id="recentes" className="text-lg font-semibold tracking-tight">
          Últimos lançamentos
        </h2>
        <Link
          to={PATHS.transactions}
          className="inline-flex min-h-11 items-center text-sm font-medium text-primary"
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
