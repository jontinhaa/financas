import { ChevronRight } from 'lucide-react'
import { Link } from 'react-router'

import { transactionPath } from '../../auth/domain/authStep.ts'
import { categoryLabel } from '../domain/categoryTree.ts'
import type { Account, Category, Transaction } from '../domain/types.ts'
import { Amount } from './Amount.tsx'

/** Uma linha da lista: descrição, categoria · conta e o valor. Abre a edição. */
export function TransactionRow({
  transaction,
  accounts,
  categories,
  date,
}: {
  transaction: Transaction
  accounts: readonly Account[]
  categories: readonly Category[]
  /** Texto curto da data, quando a lista não agrupa por dia. */
  date?: string
}) {
  const account = accounts.find((a) => a.id === transaction.accountId)
  const category = categories.find((c) => c.id === transaction.categoryId)
  const details = [
    date,
    category === undefined ? 'Sem categoria' : categoryLabel(category, categories),
    account?.name,
  ].filter((v) => v !== undefined)

  return (
    <Link
      to={transactionPath(transaction.id)}
      className="flex items-center gap-3 px-4 py-3 [@media(hover:hover)_and_(pointer:fine)]:hover:bg-muted"
    >
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate font-medium">{transaction.description}</span>
        <span className="truncate text-sm text-muted-foreground">{details.join(' · ')}</span>
      </span>
      <Amount cents={transaction.amountCents} className="shrink-0 font-medium" />
      <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
    </Link>
  )
}
