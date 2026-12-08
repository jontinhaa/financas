import type { TransactionKind } from '@financas/core'

import type { AccountKind } from './types.ts'

export const ACCOUNT_KIND_LABELS: Record<AccountKind, string> = {
  checking: 'Conta corrente',
  savings: 'Poupança',
  credit_card: 'Cartão de crédito',
  cash: 'Dinheiro vivo',
  wallet: 'Carteira digital',
}

export const KIND_LABELS: Record<TransactionKind, string> = {
  expense: 'Gasto',
  income: 'Receita',
}
