import { ChevronRight } from 'lucide-react'
import { Link } from 'react-router'

import { transactionPath } from '@financas/app-data/auth/domain/authStep.ts'
import { installmentLabel } from '@financas/app-data/card/domain/cardText.ts'
import { categoryLabel } from '@financas/app-data/ledger/domain/categoryTree.ts'
import type { Account, Category, Tag, Transaction } from '@financas/app-data/ledger/domain/types.ts'
import { Amount } from './Amount.tsx'

const CHIP = 'rounded-full px-2 py-0.5 text-xs'

/**
 * Uma linha da lista: descrição, categoria · conta, tags e o valor. Abre a
 * edição. Importado ainda sem revisão ganha o selo "a revisar"; parcela, o
 * selo "2/10". Transferência (pagamento de fatura) não tem categoria.
 */
export function TransactionRow({
  transaction,
  accounts,
  categories,
  tags = [],
  date,
  hideAccount = false,
}: {
  transaction: Transaction
  accounts: readonly Account[]
  categories: readonly Category[]
  tags?: readonly Tag[]
  /** Texto curto da data, quando a lista não agrupa por dia. */
  date?: string
  /** Lista de uma conta só (a fatura): o nome da conta sobra. */
  hideAccount?: boolean
}) {
  const account = accounts.find((a) => a.id === transaction.accountId)
  const category = categories.find((c) => c.id === transaction.categoryId)
  const details = [
    date,
    transaction.transferId !== null
      ? 'Transferência'
      : category === undefined
        ? 'Sem categoria'
        : categoryLabel(category, categories),
    hideAccount ? undefined : account?.name,
  ].filter((v) => v !== undefined)
  const tagNames = transaction.tagIds
    .map((id) => tags.find((t) => t.id === id)?.name)
    .filter((name) => name !== undefined)
  const pending = transaction.status === 'pending_review'
  const installment = transaction.installment

  return (
    <Link
      to={transactionPath(transaction.id)}
      className="flex items-center gap-3 px-4 py-3 [@media(hover:hover)_and_(pointer:fine)]:hover:bg-muted"
    >
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="truncate font-medium">{transaction.description}</span>
        <span className="truncate text-sm text-muted-foreground">{details.join(' · ')}</span>
        {(pending || installment !== null || tagNames.length > 0) && (
          <span className="flex flex-wrap gap-1 pt-0.5">
            {pending && <span className={`${CHIP} bg-warning-soft`}>a revisar</span>}
            {installment !== null && (
              <span className={`${CHIP} bg-muted`}>
                <span className="sr-only">parcela </span>
                {installmentLabel(installment)}
              </span>
            )}
            {tagNames.map((name) => (
              <span key={name} className={`${CHIP} bg-muted text-muted-foreground`}>
                {name}
              </span>
            ))}
          </span>
        )}
      </span>
      <Amount cents={transaction.amountCents} className="shrink-0 font-medium" />
      <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
    </Link>
  )
}
