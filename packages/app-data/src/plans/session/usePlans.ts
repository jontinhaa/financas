import { toLocalDate } from '@financas/core'
import { useCallback } from 'react'

import { insightsKey, type InsightsQuery } from '../../insights/session/useInsights.ts'
import type { LedgerGateway } from '../../ledger/data/ledgerGateway.ts'
import { fail, type LedgerResult } from '../../ledger/domain/errors.ts'
import { useLedgerData, useLedgerGateway } from '../../ledger/session/useLedger.ts'
import { useLoad } from '../../lib/useLoad.ts'
import { loadPlans, type PlansData } from './loadPlans.ts'

/**
 * A conta dos planos percorre 10 anos por plano: o Início, a lista e o plano
 * aberto usam a mesma resposta enquanto nada mudar.
 */
const answers = new WeakMap<
  LedgerGateway,
  { key: string; answer: Promise<LedgerResult<PlansData>> }
>()

export function cachedPlans(
  gateway: LedgerGateway,
  input: InsightsQuery,
): Promise<LedgerResult<PlansData>> {
  const key = insightsKey({ settings: null, ...input })
  const found = answers.get(gateway)
  if (found?.key === key) return found.answer
  // Valor fora do esperado: o core recusa em vez de somar errado, e a tela mostra a falha.
  const answer = loadPlans(gateway, input).catch((): LedgerResult<PlansData> => fail('unknown'))
  const entry = { key, answer }
  answers.set(gateway, entry)
  void answer.then((result) => {
    if (!result.ok && answers.get(gateway) === entry) answers.delete(gateway)
  })
  return answer
}

export function usePlans(): { result: LedgerResult<PlansData> | null; reload: () => void } {
  const gateway = useLedgerGateway()
  const { status, accounts, categories } = useLedgerData()
  const today = toLocalDate(new Date())
  const load = useCallback(
    () => cachedPlans(gateway, { accounts, categories, today }),
    [gateway, accounts, categories, today],
  )
  const { result, reload } = useLoad(`planos:${status}:${today}`, load)
  return { result: status === 'loading' ? null : result, reload }
}
