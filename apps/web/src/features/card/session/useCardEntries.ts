import {
  balancesByAccount,
  type CardStatementInput,
  type Cents,
  type LocalDate,
} from '@financas/core'
import { useCallback } from 'react'

import { useLoad } from '../../../lib/useLoad.ts'
import type { Account, CardSettings, Transaction } from '../../ledger/domain/types.ts'
import { useLedgerGateway } from '../../ledger/session/useLedger.ts'

/** Conta cartão com a configuração garantida. */
export type CardAccount = Account & { card: CardSettings }

export function isCardAccount(account: Account): account is CardAccount {
  return account.kind === 'credit_card' && account.card !== null
}

/**
 * Todos os lançamentos dos cartões pedidos, numa leitura só. A fatura é
 * calculada pelo core sobre eles (ADR 0015).
 */
export function useCardEntries(cards: readonly CardAccount[]) {
  const gateway = useLedgerGateway()
  const key = cards.map((c) => c.id).join(',')
  const load = useCallback(
    () => gateway.listAccountTransactions(key === '' ? [] : key.split(',')),
    [gateway, key],
  )
  return useLoad(`cards:${key}`, load)
}

/** Entrada do core para as faturas de um cartão. */
export function statementInput(
  card: CardAccount,
  transactions: readonly Transaction[],
  today: LocalDate,
): CardStatementInput {
  return {
    entries: transactions.filter((t) => t.accountId === card.id),
    cycle: card.card,
    openingBalanceCents: card.openingBalanceCents,
    today,
  }
}

/** Saldo do cartão (negativo = dívida), somado pelo core. */
export function cardBalance(card: CardAccount, transactions: readonly Transaction[]): Cents {
  return balancesByAccount([card], transactions).get(card.id) ?? 0
}
