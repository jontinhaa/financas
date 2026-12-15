/**
 * Dos avisos gravados para o que a tela mostra. O payload é conferido pelo
 * schema do core (aviso fora do formato fica de fora, em vez de virar texto
 * quebrado) e o texto sai do catálogo dos personagens (ADR 0009).
 */
import {
  alertPayloadSchema,
  renderAlert,
  type AlertAction,
  type AlertPayload,
} from '@financas/core'

import { formatBRL } from '../../../lib/format.ts'
import { closingPath, homePath, PATHS, transactionPath } from '../../auth/domain/authStep.ts'
import type {
  Account,
  AlertRecord,
  Category,
  Transaction,
  Wish,
} from '../../ledger/domain/types.ts'

/** Quantos avisos a tela lista (os mais novos). */
export const ALERTS_LIMIT = 50

/** Nome mostrado quando a categoria do aviso foi apagada. */
export const MISSING_CATEGORY = 'categoria apagada'

export interface AlertView {
  id: string
  personaName: string
  title: string
  body: string
  /** null quando o lançamento do aviso não existe mais. */
  link: { to: string; label: string } | null
  unread: boolean
  createdAt: string
}

interface Parsed {
  record: AlertRecord
  payload: AlertPayload
}

function parse(records: readonly AlertRecord[]): Parsed[] {
  return records.flatMap((record) => {
    const result = alertPayloadSchema.safeParse(record.payload)
    // O tipo do payload tem de ser o do vigia que gravou.
    if (!result.success || result.data.type !== record.monitorKey) return []
    return [{ record, payload: result.data }]
  })
}

/** Lançamentos que os avisos citam, para mostrar a descrição e o link. */
export function referencedTransactionIds(records: readonly AlertRecord[]): string[] {
  const ids = new Set<string>()
  for (const { payload } of parse(records)) {
    if (payload.type === 'duplicate_charge') {
      for (const t of payload.transactions) ids.add(t.id)
    } else if (
      payload.type === 'unusual_spend' ||
      payload.type === 'recurring_change' ||
      payload.type === 'fee_spotted'
    ) {
      ids.add(payload.transactionId)
      if (payload.type === 'recurring_change') ids.add(payload.previousTransactionId)
    } else if (payload.type === 'annual_bill' && payload.transactionId !== null) {
      ids.add(payload.transactionId)
    }
  }
  return [...ids]
}

function linkOf(action: AlertAction, transactions: ReadonlyMap<string, Transaction>) {
  switch (action.kind) {
    case 'transaction':
      return transactions.has(action.id)
        ? { to: transactionPath(action.id), label: 'Ver lançamento' }
        : null
    case 'budget':
      return { to: PATHS.budget, label: 'Ver orçamento' }
    case 'month':
      return { to: homePath(action.month), label: 'Ver o mês' }
    case 'wish':
      return { to: PATHS.beforeBuying, label: 'Ver a geladeira' }
    case 'recurring':
      return { to: PATHS.recurring, label: 'Ver contas que voltam' }
    case 'xray':
      return { to: PATHS.xray, label: 'Ver o Raio-X' }
    case 'closing':
      return { to: closingPath(action.month), label: 'Fazer o fechamento' }
  }
}

export function buildAlertViews(
  records: readonly AlertRecord[],
  data: {
    categories: readonly Category[]
    accounts: readonly Account[]
    transactions: readonly Transaction[]
    /** Desejos da geladeira (só quando há lembrete dela). */
    wishes?: readonly Wish[]
  },
): AlertView[] {
  const categories = new Map(data.categories.map((c) => [c.id, c.name]))
  const accounts = new Map(data.accounts.map((a) => [a.id, a.name]))
  const transactions = new Map(data.transactions.map((t) => [t.id, t]))
  const wishes = new Map((data.wishes ?? []).map((w) => [w.id, w.title]))

  return parse(records).map(({ record, payload }) => {
    const rendered = renderAlert(payload, {
      money: formatBRL,
      categoryName: (id) => categories.get(id) ?? MISSING_CATEGORY,
      accountName: (id) => accounts.get(id),
      transactionLabel: (id) => transactions.get(id)?.description,
      wishLabel: (id) => wishes.get(id),
    })
    return {
      id: record.id,
      personaName: rendered.persona.name,
      title: rendered.title,
      body: rendered.body,
      link: linkOf(rendered.action, transactions),
      unread: record.readAt === null,
      createdAt: record.createdAt,
    }
  })
}
