import { sumCents } from '@financas/core'
import { Plus } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'

import { Alert } from '../../../components/ui/alert.tsx'
import { Button } from '../../../components/ui/button.tsx'
import { Card, CardContent, CardHeader } from '../../../components/ui/card.tsx'
import { cardStatementPath } from '@financas/app-data/auth/domain/authStep.ts'
import {
  LEDGER_ERROR_MESSAGES,
  type LedgerErrorCode,
} from '@financas/app-data/ledger/domain/errors.ts'
import { ACCOUNT_KIND_LABELS } from '@financas/app-data/ledger/domain/labels.ts'
import type { Account } from '@financas/app-data/ledger/domain/types.ts'
import {
  useBalances,
  useLedgerData,
  useLedgerGateway,
  type BalancesState,
} from '@financas/app-data/ledger/session/useLedger.ts'
import { AccountForm } from './AccountForm.tsx'
import { Balance } from './Amount.tsx'
import { ConfirmAction } from './ConfirmAction.tsx'
import { LedgerError } from './LedgerError.tsx'
import { LedgerGate } from './LedgerGate.tsx'
import { PageHeader } from './PageHeader.tsx'

export function AccountsPage() {
  return (
    <LedgerGate>
      <Accounts />
    </LedgerGate>
  )
}

type Notice = { kind: 'ok'; text: string } | { kind: 'error'; code: LedgerErrorCode }

function Accounts() {
  const gateway = useLedgerGateway()
  const { accounts, reload } = useLedgerData()
  const balances = useBalances()
  const [creating, setCreating] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [notice, setNotice] = useState<Notice | null>(null)

  const active = accounts.filter((a) => a.archivedAt === null)
  const archived = accounts.filter((a) => a.archivedAt !== null)

  function done(text: string) {
    setNotice({ kind: 'ok', text })
    setCreating(false)
    setEditingId(null)
    reload()
  }

  async function setArchived(account: Account, archive: boolean) {
    const result = await gateway.setAccountArchived(account.id, archive)
    if (result.ok) done(archive ? `“${account.name}” foi arquivada.` : `“${account.name}” voltou.`)
    else setNotice({ kind: 'error', code: result.error })
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Contas"
        description="Onde o dinheiro mora: banco, cartão, carteira."
        action={
          !creating && (
            <Button
              variant="outline"
              onClick={() => {
                setCreating(true)
                setEditingId(null)
                setNotice(null)
              }}
            >
              <Plus aria-hidden />
              Nova conta
            </Button>
          )
        }
      />

      {notice?.kind === 'ok' && <Alert>{notice.text}</Alert>}
      {notice?.kind === 'error' && <LedgerError code={notice.code} />}

      {creating && (
        <Card aria-labelledby="nova-conta">
          <CardHeader>
            <h2 id="nova-conta" className="text-lg font-semibold tracking-tight">
              Nova conta
            </h2>
          </CardHeader>
          <CardContent>
            <AccountForm
              onCancel={() => {
                setCreating(false)
              }}
              onSubmit={async (input) => {
                const result = await gateway.createAccount(input)
                if (result.ok) done(`Conta “${result.value.name}” criada.`)
                return result
              }}
            />
          </CardContent>
        </Card>
      )}

      {active.length === 0 && !creating ? (
        <Card>
          <CardContent className="flex flex-col items-start gap-3 pt-6">
            <p className="text-sm">
              Nenhuma conta ainda. Cadastre a primeira para começar a lançar: o banco do dia a dia
              já basta.
            </p>
          </CardContent>
        </Card>
      ) : (
        active.length > 0 && (
          <Card aria-labelledby="contas-ativas">
            <CardHeader className="flex-row items-baseline justify-between gap-4">
              <h2 id="contas-ativas" className="text-lg font-semibold tracking-tight">
                Ativas
              </h2>
              <TotalBalance balances={balances} accounts={active} />
            </CardHeader>
            <CardContent>
              <ul className="flex flex-col divide-y">
                {active.map((account) => (
                  <li key={account.id} className="py-3 first:pt-0 last:pb-0">
                    {editingId === account.id ? (
                      <div className="flex flex-col gap-4">
                        <AccountForm
                          initial={account}
                          onCancel={() => {
                            setEditingId(null)
                          }}
                          onSubmit={async (input) => {
                            const result = await gateway.updateAccount(account.id, input)
                            if (result.ok) done(`Conta “${input.name}” salva.`)
                            return result
                          }}
                        />
                        <div className="flex flex-wrap gap-2 border-t pt-4">
                          <Button
                            type="button"
                            variant="outline"
                            onClick={() => {
                              void setArchived(account, true)
                            }}
                          >
                            Arquivar
                          </Button>
                          <ConfirmAction
                            label="Excluir conta"
                            question={`Excluir “${account.name}”? Só dá para excluir conta sem lançamentos, e não tem volta.`}
                            confirmLabel="Excluir de vez"
                            onConfirm={async () => {
                              const result = await gateway.deleteAccount(account.id)
                              if (result.ok) done(`Conta “${account.name}” excluída.`)
                              else setNotice({ kind: 'error', code: result.error })
                            }}
                          />
                        </div>
                      </div>
                    ) : (
                      <AccountRow
                        account={account}
                        balances={balances}
                        onEdit={() => {
                          setEditingId(account.id)
                          setCreating(false)
                          setNotice(null)
                        }}
                      />
                    )}
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        )
      )}

      {archived.length > 0 && (
        <details className="rounded-2xl border bg-card px-4 py-1">
          <summary className="cursor-pointer py-3 text-sm font-medium">
            Arquivadas ({archived.length})
          </summary>
          <ul className="flex flex-col divide-y border-t">
            {archived.map((account) => (
              <li key={account.id} className="flex items-center justify-between gap-4 py-3">
                <div className="flex min-w-0 flex-col">
                  <span className="truncate font-medium">{account.name}</span>
                  <span className="text-sm text-muted-foreground">
                    {ACCOUNT_KIND_LABELS[account.kind]}
                  </span>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    void setArchived(account, false)
                  }}
                >
                  Desarquivar
                </Button>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  )
}

function AccountRow({
  account,
  balances,
  onEdit,
}: {
  account: Account
  balances: BalancesState
  onEdit: () => void
}) {
  const balance = balances.status === 'ready' ? balances.byAccount.get(account.id) : undefined
  return (
    <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
      <div className="flex min-w-0 flex-col">
        <span className="truncate font-medium">{account.name}</span>
        <span className="text-sm text-muted-foreground">{ACCOUNT_KIND_LABELS[account.kind]}</span>
      </div>
      <div className="flex shrink-0 items-center justify-between gap-2 sm:justify-end">
        {balance === undefined ? (
          <span className="text-sm text-muted-foreground">…</span>
        ) : (
          <Balance cents={balance} className="font-medium" />
        )}
        <div className="flex items-center gap-1">
          {account.card !== null && (
            <Button asChild variant="ghost" size="sm">
              <Link to={cardStatementPath(account.id)} aria-label={`Fatura do ${account.name}`}>
                Fatura
              </Link>
            </Button>
          )}
          <Button variant="ghost" size="sm" onClick={onEdit} aria-label={`Editar ${account.name}`}>
            Editar
          </Button>
        </div>
      </div>
    </div>
  )
}

function TotalBalance({
  balances,
  accounts,
}: {
  balances: BalancesState
  accounts: readonly Account[]
}) {
  if (balances.status === 'loading') return null
  if (balances.status === 'error') {
    return (
      <span className="text-sm text-muted-foreground">{LEDGER_ERROR_MESSAGES[balances.error]}</span>
    )
  }
  const total = sumCents(accounts.map((a) => balances.byAccount.get(a.id) ?? 0))
  return (
    <p className="text-sm text-muted-foreground">
      Soma:{' '}
      <span className="text-foreground">
        <Balance cents={total} className="font-medium" />
      </span>
    </p>
  )
}
