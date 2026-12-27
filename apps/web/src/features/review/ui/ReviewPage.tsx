import {
  duplicateSearchWindow,
  findLikelyManualDuplicates,
  kindOfAmount,
  ruleKeyOf,
} from '@financas/core'
import { useCallback, useId, useState } from 'react'
import { Link } from 'react-router'

import { Alert } from '../../../components/ui/alert.tsx'
import { Button } from '../../../components/ui/button.tsx'
import { Card, CardContent } from '../../../components/ui/card.tsx'
import { NativeSelect } from '../../../components/ui/select.tsx'
import { formatShortDay } from '@financas/app-data/lib/format.ts'
import { useLoad } from '@financas/app-data/lib/useLoad.ts'
import { useOnline } from '../../../lib/useOnline.ts'
import { PATHS } from '@financas/app-data/auth/domain/authStep.ts'
import { plural } from '@financas/app-data/import/domain/importText.ts'
import {
  buildCategoryTree,
  categoryLabel,
  selectableCategories,
} from '@financas/app-data/ledger/domain/categoryTree.ts'
import {
  ok,
  type LedgerErrorCode,
  type LedgerResult,
} from '@financas/app-data/ledger/domain/errors.ts'
import type { Account, Transaction } from '@financas/app-data/ledger/domain/types.ts'
import { useLedgerData, useLedgerGateway } from '@financas/app-data/ledger/session/useLedger.ts'
import { Amount } from '../../ledger/ui/Amount.tsx'
import { LedgerError } from '../../ledger/ui/LedgerError.tsx'
import { LedgerGate } from '../../ledger/ui/LedgerGate.tsx'
import { PageHeader } from '../../ledger/ui/PageHeader.tsx'
import { useInvoiceLeftovers } from '../useInvoiceLeftovers.ts'
import { InvoiceLeftovers } from './InvoiceLeftovers.tsx'

/** Quantos itens a fila mostra por vez: a lista inteira pode ter milhares. */
const PAGE = 50

export function ReviewPage() {
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Revisar"
        description="Confira a categoria dos lançamentos importados. O app aprende com cada escolha."
      />
      <LedgerGate>
        <Content />
      </LedgerGate>
    </div>
  )
}

function Content() {
  const { left, reload } = useInvoiceLeftovers()
  /** Lançar uma linha da fatura pode pôr um item novo na fila de baixo. */
  const [round, setRound] = useState(0)
  return (
    <>
      {left !== null && (
        <InvoiceLeftovers
          left={left}
          onChange={() => {
            reload()
            setRound((n) => n + 1)
          }}
        />
      )}
      <Review key={round} />
    </>
  )
}

interface Queue {
  pending: Transaction[]
  /** Importado → lançamento manual que parece ser o mesmo. */
  duplicates: Map<string, Transaction>
}

function Review() {
  const gateway = useLedgerGateway()
  const online = useOnline()
  const load = useCallback(async (): Promise<LedgerResult<Queue>> => {
    const pending = await gateway.listPendingReview()
    if (!pending.ok) return pending
    const window = duplicateSearchWindow(pending.value)
    if (window === null) return ok({ pending: pending.value, duplicates: new Map() })
    const manual = await gateway.listManualTransactions(window.accountIds, window.from, window.to)
    if (!manual.ok) return manual
    const pairs = findLikelyManualDuplicates(pending.value, manual.value)
    const byId = new Map(manual.value.map((t) => [t.id, t]))
    const duplicates = new Map<string, Transaction>()
    for (const [importedId, manualId] of pairs) {
      const found = byId.get(manualId)
      if (found !== undefined) duplicates.set(importedId, found)
    }
    return ok({ pending: pending.value, duplicates })
  }, [gateway])
  const { result, reload } = useLoad('review', load)

  /** Categoria escolhida em cada item; sem entrada, vale a sugerida. */
  const [chosen, setChosen] = useState<Record<string, string>>({})
  /** Já resolvidos nesta tela: somem na hora, antes de a lista recarregar. */
  const [done, setDone] = useState<ReadonlySet<string>>(new Set())
  const [notDuplicate, setNotDuplicate] = useState<ReadonlySet<string>>(new Set())
  const [limit, setLimit] = useState(PAGE)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<LedgerErrorCode | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  /**
   * O item resolvido some da tela; o foco vai para o aviso do que aconteceu,
   * em vez de cair no começo da página. Referência estável: só roda quando o
   * aviso aparece.
   */
  const focusNotice = useCallback((el: HTMLDivElement | null) => {
    el?.focus()
  }, [])

  if (result === null) {
    return (
      <p role="status" className="text-sm text-muted-foreground">
        Carregando…
      </p>
    )
  }
  if (!result.ok) {
    return (
      <div className="flex flex-col items-start gap-3">
        <LedgerError code={result.error} />
        <Button variant="outline" onClick={reload}>
          Tentar de novo
        </Button>
      </div>
    )
  }

  const pending = result.value.pending.filter((t) => !done.has(t.id))
  const categoryOf = (t: Transaction): string | null => {
    const picked = chosen[t.id]
    return picked === undefined ? t.categoryId : picked === '' ? null : picked
  }
  const withCategory = pending.filter((t) => categoryOf(t) !== null)

  async function run<T>(
    action: () => Promise<LedgerResult<T>>,
    after: (value: T) => { ids: string[]; text: string },
  ) {
    setBusy(true)
    setError(null)
    setNotice(null)
    const outcome = await action()
    setBusy(false)
    if (!outcome.ok) {
      setError(outcome.error)
      return
    }
    const { ids, text } = after(outcome.value)
    setDone((prev) => new Set([...prev, ...ids]))
    setNotice(text)
    reload()
  }

  function merge(t: Transaction, manual: Transaction) {
    // Só a escolha feita na tela vale; a sugestão das regras não confirma sozinha.
    const picked = chosen[t.id]
    const categoryId = picked === undefined || picked === '' ? null : picked
    void run(
      () => gateway.mergeDuplicate(t.id, manual.id, categoryId),
      (confirmed) =>
        confirmed
          ? { ids: [t.id], text: 'Pronto: ficou um lançamento só, com os dados do extrato.' }
          : {
              ids: [],
              text: 'Pronto: ficou um lançamento só. Falta escolher a categoria dele aqui embaixo.',
            },
    )
  }

  function markPayment(t: Transaction, from: Account) {
    void run(
      () => gateway.markCardPayment(t.id, from.id),
      () => ({
        ids: [t.id],
        text: `Pronto: virou pagamento da fatura, saindo de ${from.name}. Ele quita a fatura mais antiga.`,
      }),
    )
  }

  function confirm(items: Transaction[]) {
    const confirmations = items.map((t) => {
      const categoryId = categoryOf(t)
      return {
        id: t.id,
        categoryId,
        pattern: categoryId === null ? null : ruleKeyOf(t.description),
      }
    })
    void run(
      () => gateway.confirmReview(confirmations),
      () => ({
        ids: items.map((t) => t.id),
        text:
          items.length === 1
            ? 'Confirmado.'
            : `${plural(items.length, 'confirmado', 'confirmados')}.`,
      }),
    )
  }

  if (pending.length === 0) {
    return (
      <Card>
        <CardContent className="flex flex-col items-start gap-3 pt-6">
          {notice !== null && (
            <Alert ref={focusNotice} tabIndex={-1} className="w-full focus:outline-none">
              {notice}
            </Alert>
          )}
          <p className="text-sm">
            Tudo revisado. Quando você importar um extrato, os lançamentos novos aparecem aqui.
          </p>
          <Button asChild variant="outline">
            <Link to={PATHS.importStatement}>Importar extrato</Link>
          </Button>
        </CardContent>
      </Card>
    )
  }

  return (
    <>
      <div className="flex flex-col gap-3">
        <p className="text-sm" aria-live="polite">
          {plural(pending.length, 'lançamento', 'lançamentos')} para revisar.
        </p>
        {withCategory.length > 0 && (
          <div>
            <Button
              type="button"
              disabled={busy || !online}
              onClick={() => {
                confirm(withCategory)
              }}
            >
              Confirmar{' '}
              {withCategory.length === 1
                ? 'o que já tem'
                : `os ${withCategory.length.toLocaleString('pt-BR')} que já têm`}{' '}
              categoria
            </Button>
          </div>
        )}
        {notice !== null && (
          <Alert ref={focusNotice} tabIndex={-1} className="focus:outline-none">
            {notice}
          </Alert>
        )}
        <LedgerError code={error} />
      </div>

      <ul className="flex flex-col gap-3">
        {pending.slice(0, limit).map((t) => {
          const duplicate = notDuplicate.has(t.id) ? undefined : result.value.duplicates.get(t.id)
          return (
            <li key={t.id}>
              <ReviewItem
                transaction={t}
                categoryId={categoryOf(t)}
                duplicate={duplicate}
                disabled={busy || !online}
                onCategory={(id) => {
                  setChosen((prev) => ({ ...prev, [t.id]: id }))
                }}
                onConfirm={() => {
                  confirm([t])
                }}
                onMerge={(manual) => {
                  merge(t, manual)
                }}
                onCardPayment={(from) => {
                  markPayment(t, from)
                }}
                onNotDuplicate={() => {
                  setNotDuplicate((prev) => new Set([...prev, t.id]))
                }}
              />
            </li>
          )
        })}
      </ul>

      {pending.length > limit && (
        <div>
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              setLimit((n) => n + PAGE)
            }}
          >
            Mostrar mais {Math.min(PAGE, pending.length - limit)}
          </Button>
        </div>
      )}
    </>
  )
}

function ReviewItem({
  transaction,
  categoryId,
  duplicate,
  disabled,
  onCategory,
  onConfirm,
  onMerge,
  onCardPayment,
  onNotDuplicate,
}: {
  transaction: Transaction
  categoryId: string | null
  duplicate: Transaction | undefined
  disabled: boolean
  onCategory: (id: string) => void
  onConfirm: () => void
  onMerge: (manual: Transaction) => void
  onCardPayment: (from: Account) => void
  onNotDuplicate: () => void
}) {
  const { accounts, categories } = useLedgerData()
  const account = accounts.find((a) => a.id === transaction.accountId)
  const kind = kindOfAmount(transaction.amountCents)
  const options = buildCategoryTree(
    selectableCategories(categories, transaction.categoryId),
    kind,
  ).flatMap(({ category, children }) => [category, ...children])
  const suggested = transaction.categoryId !== null && categoryId === transaction.categoryId
  const selectId = `categoria-${transaction.id}`
  // Entrada no cartão sem par manual: pode ser o pagamento da fatura que veio
  // no OFX (ADR 0015). Paga-se de conta comum, não de outro cartão.
  const payFrom =
    account?.kind === 'credit_card' && transaction.amountCents > 0 && duplicate === undefined
      ? accounts.filter((a) => a.archivedAt === null && a.kind !== 'credit_card')
      : []

  return (
    <Card>
      <CardContent className="flex flex-col gap-3 pt-4">
        <div className="flex items-start gap-3">
          <div className="flex min-w-0 flex-1 flex-col">
            <span className="font-medium break-words">{transaction.description}</span>
            <span className="text-sm text-muted-foreground">
              {formatShortDay(transaction.occurredOn)}
              {account !== undefined && ` · ${account.name}`}
            </span>
          </div>
          <Amount cents={transaction.amountCents} className="shrink-0 font-medium" />
        </div>

        {duplicate !== undefined && (
          <Alert variant="warning" className="flex flex-col gap-2">
            <span>
              Parece “{duplicate.description}” de {formatShortDay(duplicate.occurredOn)}, que você
              já tinha lançado. Se for o mesmo, fica um só, com os dados do extrato.
            </span>
            <span className="flex flex-wrap gap-2">
              <Button
                type="button"
                size="sm"
                disabled={disabled}
                aria-label={`É o mesmo: ${transaction.description}`}
                onClick={() => {
                  onMerge(duplicate)
                }}
              >
                É o mesmo
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                aria-label={`Não é o mesmo: ${transaction.description}`}
                onClick={onNotDuplicate}
              >
                Não é
              </Button>
            </span>
          </Alert>
        )}

        {payFrom.length > 0 && (
          <CardPaymentChoice
            transaction={transaction}
            accounts={payFrom}
            disabled={disabled}
            onChoose={onCardPayment}
          />
        )}

        <div className="flex flex-col gap-1.5">
          <label htmlFor={selectId} className="text-sm font-medium">
            Categoria
          </label>
          <NativeSelect
            id={selectId}
            value={categoryId ?? ''}
            onChange={(e) => {
              onCategory(e.target.value)
            }}
            {...(suggested ? { 'aria-describedby': `${selectId}-dica` } : {})}
          >
            <option value="">Sem categoria</option>
            {options.map((c) => (
              <option key={c.id} value={c.id}>
                {categoryLabel(c, categories)}
              </option>
            ))}
          </NativeSelect>
          {suggested && (
            <p id={`${selectId}-dica`} className="text-sm text-muted-foreground">
              Sugerida pelas suas regras.
            </p>
          )}
        </div>
        <div>
          <Button
            type="button"
            variant="outline"
            disabled={disabled}
            aria-label={`Confirmar ${transaction.description}`}
            onClick={onConfirm}
          >
            Confirmar
          </Button>
        </div>
      </CardContent>
    </Card>
  )
}

/** "É pagamento da fatura": escolhe de que conta o dinheiro saiu. */
function CardPaymentChoice({
  transaction,
  accounts,
  disabled,
  onChoose,
}: {
  transaction: Transaction
  accounts: readonly Account[]
  disabled: boolean
  onChoose: (from: Account) => void
}) {
  const selectId = useId()
  const [fromId, setFromId] = useState(accounts[0]?.id ?? '')
  const from = accounts.find((a) => a.id === fromId)
  return (
    <Alert className="flex flex-col gap-3">
      <span>
        Se for o pagamento da fatura, diga de que conta saiu. Ele vira transferência e quita a
        fatura mais antiga, em vez de abater a próxima.
      </span>
      <span className="flex flex-col gap-1.5">
        <label htmlFor={selectId} className="text-sm font-medium">
          Saiu de
        </label>
        <NativeSelect
          id={selectId}
          value={fromId}
          onChange={(e) => {
            setFromId(e.target.value)
          }}
        >
          {accounts.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </NativeSelect>
      </span>
      <span>
        <Button
          type="button"
          size="sm"
          disabled={disabled || from === undefined}
          aria-label={`É pagamento da fatura: ${transaction.description}`}
          onClick={() => {
            if (from !== undefined) onChoose(from)
          }}
        >
          É pagamento da fatura
        </Button>
      </span>
    </Alert>
  )
}
