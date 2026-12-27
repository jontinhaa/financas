/**
 * A entrada dos painéis para o app (ADR 0047). Painéis, retrospectiva, semana e
 * planos leem o mesmo histórico inteiro: ele é lido uma vez por mudança nos dados.
 */
import { toLocalDate, type InsightsInput, type LocalDate } from '@financas/core'
import { useCallback } from 'react'

import type { LedgerGateway } from '../../ledger/data/ledgerGateway.ts'
import { fail, ok, type LedgerResult } from '../../ledger/domain/errors.ts'
import type { Account, Category } from '../../ledger/domain/types.ts'
import { ledgerWriteVersion } from '../../ledger/session/ledgerWrites.ts'
import { useLedgerData, useLedgerGateway } from '../../ledger/session/useLedger.ts'
import { useLoad } from '../../lib/useLoad.ts'
import { buildInsightsInput } from '../domain/buildInsightsInput.ts'
import { mergeInsightSettings } from '../domain/insightSettings.ts'
import { loadInsightsHistory } from './insightsHistory.ts'

export interface InsightsQuery {
  accounts: readonly Account[]
  categories: readonly Category[]
  today: LocalDate
  /** O que a pessoa trocou nos ajustes dos painéis, como veio do aparelho. */
  settings?: unknown
}

const answers = new WeakMap<
  LedgerGateway,
  { key: string; answer: Promise<LedgerResult<InsightsInput>> }
>()

export const insightsKey = ({ accounts, categories, today, settings }: InsightsQuery): string =>
  [
    today,
    ledgerWriteVersion(),
    accounts.length,
    categories.length,
    settings === undefined ? '' : JSON.stringify(settings),
  ].join(':')

export function cachedInsights(
  gateway: LedgerGateway,
  query: InsightsQuery,
): Promise<LedgerResult<InsightsInput>> {
  const key = insightsKey(query)
  const found = answers.get(gateway)
  if (found?.key === key) return found.answer
  const answer = load(gateway, query).catch((): LedgerResult<InsightsInput> => fail('unknown'))
  const entry = { key, answer }
  answers.set(gateway, entry)
  void answer.then((result) => {
    if (!result.ok && answers.get(gateway) === entry) answers.delete(gateway)
  })
  return answer
}

async function load(
  gateway: LedgerGateway,
  { accounts, categories, today, settings }: InsightsQuery,
): Promise<LedgerResult<InsightsInput>> {
  const history = await loadInsightsHistory(gateway, accounts, today)
  if (!history.ok) return history
  return ok(
    buildInsightsInput({
      today,
      accounts,
      categories,
      settings: mergeInsightSettings(categories, settings),
      ...history.value,
    }),
  )
}

export function useInsights(settings?: unknown): {
  result: LedgerResult<InsightsInput> | null
  reload: () => void
} {
  const gateway = useLedgerGateway()
  const { status, accounts, categories } = useLedgerData()
  const today = toLocalDate(new Date())
  // Texto, e não objeto: quem chama pode montar os ajustes de novo a cada desenho.
  const text = JSON.stringify(settings ?? null)
  const read = useCallback(
    () =>
      cachedInsights(gateway, {
        accounts,
        categories,
        today,
        settings: JSON.parse(text) as unknown,
      }),
    [gateway, accounts, categories, today, text],
  )
  const { result, reload } = useLoad(`paineis:${status}:${today}:${text}`, read)
  return { result: status === 'loading' ? null : result, reload }
}
