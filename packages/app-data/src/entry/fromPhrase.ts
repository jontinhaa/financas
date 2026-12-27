/**
 * Da frase para o rascunho: quando a frase é uma transferência, uma fatura
 * paga, uma compra parcelada ou uma data à frente, a tela abre preenchida com
 * o que foi lido em vez de mandar escrever de novo.
 */
import type { ParsedEntry, PhraseFailure, PhrasePartial } from '@financas/core'

import type { Transaction } from '../ledger/domain/types.ts'
import type { EntryDraft } from './entryDraft.ts'

export interface PhraseStart {
  draft: Partial<EntryDraft>
  /** O que dizer ao lado do botão que abre a tela. */
  text: string
}

const START_TEXTS: Partial<Record<PhraseFailure, string>> = {
  transfer: 'Esse dinheiro só muda de conta, então não conta como gasto.',
  card_payment:
    'Pagar a fatura não é gasto novo: as compras já contaram. Vai como transferência para o cartão.',
  installments: 'Compra parcelada: cada parcela entra na fatura do seu mês.',
  future_date: 'Essa data ainda não chegou. Dá para deixar marcado, e entra em O que vem aí.',
  needs_account: 'Só falta a conta.',
  ambiguous_account: 'Esse nome bate com mais de uma conta. Qual delas?',
}

export function startFromFailure(
  reason: PhraseFailure,
  partial: PhrasePartial | undefined,
): PhraseStart | null {
  const text = START_TEXTS[reason]
  if (text === undefined || partial === undefined) return null
  const { cents, accountId, ...rest } = partial
  return { text, draft: { ...rest, cents: cents ?? 0, accountId: accountId ?? '' } }
}

/** O lançamento que o Financin leu, para ajustar na tela. */
export function draftOfEntry(entry: ParsedEntry): Partial<EntryDraft> {
  return {
    kind: entry.kind,
    cents: Math.abs(entry.amountCents),
    description: entry.description,
    occurredOn: entry.occurredOn,
    accountId: entry.accountId,
    categoryId: entry.categoryId,
  }
}

/** A conta do último lançamento feito à mão: importação e transferência não dizem o costume. */
export function lastAccount(
  rows: readonly Transaction[],
  usable: readonly string[],
): string | null {
  let last: Transaction | null = null
  for (const row of rows) {
    if (row.source === 'import' || row.transferId !== null) continue
    if (!usable.includes(row.accountId)) continue
    if (last === null || row.createdAt > last.createdAt) last = row
  }
  return last?.accountId ?? null
}
