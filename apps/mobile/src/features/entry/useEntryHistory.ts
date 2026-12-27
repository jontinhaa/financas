import { useLedgerGateway } from '@financas/app-data/ledger/session/useLedger.ts'
import type { CategoryRule, Transaction } from '@financas/app-data/ledger/domain/types.ts'
import { ok } from '@financas/app-data/ledger/domain/errors.ts'
import { useLoad } from '@financas/app-data/lib/useLoad.ts'
import { addDays, toLocalDate } from '@financas/core'
import { useCallback } from 'react'

export interface EntryHistory {
  rows: readonly Transaction[]
  rules: readonly CategoryRule[]
}

const NOTHING: EntryHistory = { rows: [], rules: [] }
/** Um ano: pega a conta anual e não pesa na digitação. */
const LOOKBACK_DAYS = 365

/** O passado que ajuda a preencher. Sem ele o formulário funciona igual, só não sugere. */
export function useEntryHistory(): EntryHistory {
  const gateway = useLedgerGateway()
  const today = toLocalDate(new Date())
  const load = useCallback(async () => {
    const [rows, rules] = await Promise.all([
      gateway.listTransactionsBetween(addDays(today, -LOOKBACK_DAYS), addDays(today, 1)),
      gateway.listRules(),
    ])
    return ok({ rows: rows.ok ? rows.value : [], rules: rules.ok ? rules.value : [] })
  }, [gateway, today])
  const { result } = useLoad(`historico:${today}`, load)
  return result?.ok === true ? result.value : NOTHING
}
