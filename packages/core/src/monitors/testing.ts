/**
 * Ajudantes dos testes dos vigias: ids no formato uuid (o payload exige) e um
 * MonitorInput com padrões razoáveis. Dados inventados.
 */
import type { MonitorInput, MonitorKey, MonitorRule, MonitorTransaction } from './types.ts'

/** uuid v4 válido a partir de um nome curto: id('mercado') é sempre o mesmo. */
export function id(name: string): string {
  let hash = 0
  for (const char of name) hash = (hash * 31 + char.charCodeAt(0)) >>> 0
  const hex = hash.toString(16).padStart(8, '0')
  let tail = ''
  for (let i = 0; i < name.length; i++) tail += name.charCodeAt(i).toString(16)
  return `${hex}-0000-4000-8000-${tail.padEnd(12, '0').slice(0, 12)}`
}

export const ACCOUNT = id('conta')

export const CATEGORIES = [
  { id: id('mercado'), kind: 'expense' as const, parentId: null },
  { id: id('lazer'), kind: 'expense' as const, parentId: null },
  { id: id('delivery'), kind: 'expense' as const, parentId: null },
  { id: id('ifood'), kind: 'expense' as const, parentId: id('delivery') },
  { id: id('salario'), kind: 'income' as const, parentId: null },
]

let sequence = 0

export function tx(
  occurredOn: string,
  amountCents: number,
  categoryName: string | null,
  extra: Partial<MonitorTransaction> = {},
): MonitorTransaction {
  sequence += 1
  return {
    id: id(`tx${String(sequence)}`),
    accountId: ACCOUNT,
    categoryId: categoryName === null ? null : id(categoryName),
    amountCents,
    occurredOn,
    transferId: null,
    installmentGroupId: null,
    description: categoryName ?? 'sem nome',
    ...extra,
  }
}

export function rule(monitorKey: MonitorKey, extra: Partial<MonitorRule> = {}): MonitorRule {
  return {
    id: id(`regra-${monitorKey}`),
    monitorKey,
    dayOfMonth: null,
    localTime: '09:00',
    ...extra,
  }
}

export function input(extra: Partial<MonitorInput> = {}): MonitorInput {
  return {
    now: { date: '2026-12-10', time: '12:00' },
    transactions: [],
    categories: CATEGORIES,
    budgets: [],
    reimbursements: [],
    firstActivity: '2026-01-01',
    rules: [],
    ...extra,
  }
}
