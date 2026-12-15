/**
 * Vigias automáticos (ADR 0009 e 0017): o que entra e o que sai de cada um.
 *
 * Cada vigia é uma função pura: recebe os lançamentos, as categorias, os
 * tetos e os reembolsos de uma pessoa e devolve rascunhos de aviso. Sem IA,
 * sem rede. Quem grava, entrega e formata é o servidor e a UI.
 */
import type { BudgetRow } from '../dashboard/budget.ts'
import type { DashboardRow, ReimbursementLink } from '../dashboard/flows.ts'
import type { TransactionKind } from '../ledger/kinds.ts'
import type { SeriesStatusMap, StoredSeries } from '../recurring/status.ts'
import type { LocalDate } from '../time.ts'
import type { AlertPayload } from './payload.ts'

export const MONITOR_KEYS = [
  'duplicate_charge',
  'unusual_spend',
  'budget_threshold',
  'trends',
  'monthly_close',
  'wish_check',
  'recurring_change',
  'annual_bill',
  'fee_spotted',
] as const
export type MonitorKey = (typeof MONITOR_KEYS)[number]

/** Um lançamento com o que os vigias precisam além do painel. */
export interface MonitorTransaction extends DashboardRow {
  description: string
  /** Parcelas da mesma compra têm o mesmo grupo e não são cobrança repetida. */
  installmentGroupId: string | null
}

/** Um desejo da geladeira esperando a pergunta (ADR 0026). O nome não vem: fica no banco. */
export interface MonitorWish {
  id: string
  amountCents: number
  /** Dia de perguntar se ainda quer (Belém). */
  remindOn: LocalDate
}

export interface MonitorCategory {
  id: string
  kind: TransactionKind
  parentId: string | null
}

/** Uma regra embutida (alert_rules com kind = 'builtin'). */
export interface MonitorRule {
  id: string
  monitorKey: MonitorKey
  /** Dia do mês do fechamento (só no monthly_close); null = padrão. */
  dayOfMonth: number | null
  /** Hora local "HH:MM" a partir da qual os vigias agendados falam. */
  localTime: string
}

/** Hora local de Belém, como o relógio da parede: data e "HH:MM". */
export interface LocalClock {
  date: LocalDate
  time: string
}

export interface MonitorInput {
  now: LocalClock
  /** Lançamentos de monitorWindow(now.date). */
  transactions: readonly MonitorTransaction[]
  categories: readonly MonitorCategory[]
  budgets: readonly BudgetRow[]
  reimbursements: readonly ReimbursementLink[]
  /** Data do lançamento mais antigo de todos; null = nenhum. */
  firstActivity: LocalDate | null
  /** Só as regras ligadas. */
  rules: readonly MonitorRule[]
  /** Desejos esperando com remind_on até hoje (geladeira, ADR 0026). */
  wishes?: readonly MonitorWish[]
  /** Contas de cartão: "LOJA 02/10" nelas é parcela, não assinatura (ADR 0027). */
  cardAccountIds?: readonly string[]
  /** Decisões sobre as séries (é conta fixa, ignorar), com a chave em hash. */
  recurringSeries?: readonly StoredSeries[]
  /**
   * As decisões que casam com as séries achadas agora, pela chave em texto.
   * Quem roda preenche com withSeriesStatus (o hash é assíncrono).
   */
  seriesStatus?: SeriesStatusMap
}

/** Um aviso pronto para gravar. O texto sai do catálogo na hora de mostrar. */
export interface AlertDraft {
  ruleId: string
  monitorKey: MonitorKey
  /** Igual para o mesmo aviso em qualquer rodada: o banco guarda uma vez só. */
  dedupeKey: string
  payload: AlertPayload
}
