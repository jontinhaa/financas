/**
 * Fila do aparelho (ADR 0043): o que a pessoa lançou e o servidor ainda não
 * confirmou. Cada item nasce com uma chave própria, que o servidor usa para não
 * gravar duas vezes.
 */
import type { BillPayment, TransactionInput } from '@financas/core'

import type { BillBook } from '../bills/domain/types.ts'
import type { LedgerErrorCode } from '../ledger/domain/errors.ts'
import type {
  InstallmentPurchaseInput,
  Transaction,
  TransferInput,
} from '../ledger/domain/types.ts'

export type PendingAction =
  | { kind: 'transaction'; input: TransactionInput; tagIds: readonly string[] }
  | { kind: 'installments'; input: InstallmentPurchaseInput }
  | { kind: 'transfer'; input: TransferInput }

export interface PendingEntry {
  key: string
  action: PendingAction
  createdAt: string
  /** Quantas vezes já saiu daqui. Zero = o servidor com certeza não tem. */
  attempts: number
  /** O servidor recusou: não tenta de novo sozinho; a pessoa corrige ou descarta. */
  refused: LedgerErrorCode | null
  /** A pessoa excluiu antes de confirmar: falta garantir que não ficou no servidor. */
  cancelled: boolean
  /** Id que ganhou no servidor, quando já se sabe que chegou mas falta fechar o envio. */
  serverId?: string
  /** Parcelas (pelo número) que a pessoa excluiu antes de a compra subir. */
  dropped?: readonly number[]
}

/** O que a pessoa disse de um vencimento sem internet. `payment` nulo = desmarcou. */
export interface PendingBillMark {
  billId: string
  dueOn: string
  payment: BillPayment | null
}

/** As contas como ficam com o que ainda não subiu. */
export function withBillMarks(book: BillBook, marks: readonly PendingBillMark[]): BillBook {
  if (marks.length === 0) return book
  const said = new Set(marks.map((m) => `${m.billId}|${m.dueOn}`))
  return {
    ...book,
    payments: [
      ...book.payments.filter((p) => !said.has(`${p.billId}|${p.dueOn}`)),
      ...marks.flatMap((m) => (m.payment === null ? [] : [m.payment])),
    ],
  }
}

const PREFIX = 'fila:'

/** Id de um lançamento que ainda está só no aparelho. Nunca vai ao servidor. */
export function isPendingId(id: string): boolean {
  return id.startsWith(PREFIX)
}

export function pendingKeyOf(id: string): string | null {
  return isPendingId(id) ? (id.slice(PREFIX.length).split(':')[0] ?? null) : null
}

/** A linha do servidor é este item da fila? Enquanto os dois existem, só um pode contar. */
export function isSameEntry(t: Transaction, entry: PendingEntry): boolean {
  switch (entry.action.kind) {
    case 'transaction':
      return t.id === entry.serverId
    case 'installments':
      return t.installment?.groupId === entry.key
    case 'transfer':
      return t.transferId === entry.key
  }
}

/** Os lançamentos que o item vira na tela, já com a mesma forma dos do servidor. */
export function rowsOf(entry: PendingEntry): Transaction[] {
  const base: Pick<
    Transaction,
    | 'source'
    | 'status'
    | 'createdAt'
    | 'importId'
    | 'bankDescription'
    | 'tagIds'
    | 'transferId'
    | 'installment'
  > = {
    source: 'manual',
    status: 'confirmed',
    createdAt: entry.createdAt,
    importId: null,
    bankDescription: null,
    tagIds: [],
    transferId: null,
    installment: null,
  }
  const { action, key } = entry
  switch (action.kind) {
    case 'transaction':
      return [{ ...base, ...action.input, id: PREFIX + key, tagIds: [...action.tagIds] }]
    case 'installments':
      return action.input.parcels
        .map((p, index) => ({
          ...base,
          id: `${PREFIX}${key}:${String(index + 1)}`,
          accountId: action.input.accountId,
          categoryId: action.input.categoryId,
          amountCents: p.amountCents,
          occurredOn: p.occurredOn,
          description: action.input.description,
          installment: { groupId: key, number: index + 1, count: action.input.parcels.length },
        }))
        .filter((t) => entry.dropped?.includes(t.installment.number) !== true)
    case 'transfer':
      return (
        [
          ['de', action.input.fromAccountId, -action.input.amountCents],
          ['para', action.input.toAccountId, action.input.amountCents],
        ] as const
      ).map(([leg, accountId, amountCents]) => ({
        ...base,
        id: `${PREFIX}${key}:${leg}`,
        accountId,
        categoryId: null,
        amountCents,
        occurredOn: action.input.occurredOn,
        description: action.input.description,
        transferId: key,
      }))
  }
}

/** A falha passa sozinha (rede, sessão a renovar, servidor cheio) ou é do conteúdo? */
export function isTemporary(error: LedgerErrorCode): boolean {
  return (
    error === 'network' ||
    error === 'session_expired' ||
    error === 'insufficient_aal' ||
    error === 'rate_limited' ||
    error === 'unknown'
  )
}
