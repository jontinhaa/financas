/**
 * Dos avisos gravados para o que a tela mostra. O payload é conferido pelo
 * schema do core (aviso fora do formato fica de fora, em vez de virar texto
 * quebrado) e o texto sai do catálogo dos personagens (ADR 0009).
 */
import {
  alertPayloadSchema,
  alertStanding,
  isWishOpen,
  renderAlert,
  type AlertAction,
  type AlertPayload,
  type BudgetRow,
  type LocalDate,
  type RenderContext,
} from '@financas/core'

import { formatBRL } from '../../lib/format.ts'
import { closingPath, homePath, PATHS, transactionPath } from '../../auth/domain/authStep.ts'
import type {
  Account,
  AlertRecord,
  Category,
  Reimbursement,
  Transaction,
  Wish,
} from '../../ledger/domain/types.ts'

/** Quantos avisos a tela lista (os mais novos). */
export const ALERTS_LIMIT = 50

/** Nome mostrado quando a categoria do aviso foi apagada. */
export const MISSING_CATEGORY = 'categoria apagada'

/** O que a tela de avisos lê (loadAlerts). */
export interface LoadedAlerts {
  alerts: AlertRecord[]
  transactions: Transaction[]
  wishes: Wish[]
  today: LocalDate
  /** Dos meses que os avisos de teto e de foco citam; vazio quando não há nenhum. */
  monthTransactions: Transaction[]
  budgets: BudgetRow[]
  reimbursements: Reimbursement[]
}

export interface AlertView {
  id: string
  personaName: string
  title: string
  body: string
  /** null quando o lançamento do aviso não existe mais. */
  link: { to: string; label: string } | null
  /** O mesmo destino, sem o caminho do site: o app abre a tela dele. */
  action: AlertAction
  monitorKey: AlertRecord['monitorKey']
  unread: boolean
  /** Deixou de valer depois que saiu: o texto já diz por quê. */
  outdated: boolean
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

/** O conteúdo dos avisos que esta versão entende. */
export const payloadsOf = (records: readonly AlertRecord[]): AlertPayload[] =>
  parse(records).map((p) => p.payload)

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
  data: Omit<LoadedAlerts, 'alerts'> & {
    categories: readonly Category[]
    accounts: readonly Account[]
  },
): AlertView[] {
  const categories = new Map(data.categories.map((c) => [c.id, c.name]))
  const accounts = new Map(data.accounts.map((a) => [a.id, a.name]))
  const transactions = new Map(data.transactions.map((t) => [t.id, t]))
  const wishes = new Map(data.wishes.map((w) => [w.id, w.title]))
  const standing = alertStanding({
    today: data.today,
    categories: data.categories,
    transactions: data.monthTransactions,
    budgets: data.budgets,
    reimbursements: data.reimbursements,
    cited: transactions,
    openWishes: new Set(data.wishes.filter((w) => isWishOpen(w.status)).map((w) => w.id)),
  })

  return parse(records).map(({ record, payload }) => {
    const context: RenderContext = {
      money: formatBRL,
      categoryName: (id) => categories.get(id) ?? MISSING_CATEGORY,
      accountName: (id) => accounts.get(id),
      transactionLabel: (id) => transactions.get(id)?.description,
      wishLabel: (id) => wishes.get(id),
    }
    const now = standing(payload, context)
    const rendered = renderAlert(now.stands ? now.payload : payload, context)
    return {
      id: record.id,
      personaName: rendered.persona.name,
      title: now.stands ? rendered.title : now.title,
      body: now.stands ? rendered.body : now.body,
      link: linkOf(rendered.action, transactions),
      action: rendered.action,
      monitorKey: record.monitorKey,
      unread: record.readAt === null,
      outdated: !now.stands,
      createdAt: record.createdAt,
    }
  })
}
