/**
 * Carrega o histórico inteiro e monta a entrada dos painéis (plano dos
 * painéis, seção 3.5; ADR 0035). A leitura usa um método próprio do
 * LedgerGateway (só as colunas do InsightRow, em páginas de 1000) e fica
 * guardada na memória enquanto a moldura logada existir: trocar de painel não
 * lê o banco de novo. Os ajustes vêm do localStorage.
 */
import { toLocalDate, type InsightsInput } from '@financas/core'
import { useCallback, useMemo, useSyncExternalStore } from 'react'

import { useLoad } from '@financas/app-data/lib/useLoad.ts'
import { fail, ok, type LedgerResult } from '@financas/app-data/ledger/domain/errors.ts'
import {
  ledgerWriteVersion,
  subscribeLedgerWrites,
} from '@financas/app-data/ledger/session/ledgerWrites.ts'
import { useLedgerData, useLedgerGateway } from '@financas/app-data/ledger/session/useLedger.ts'
import { buildInsightsInput } from '@financas/app-data/insights/domain/buildInsightsInput.ts'
import {
  loadInsightsHistory,
  type InsightsHistory,
} from '@financas/app-data/insights/session/insightsHistory.ts'
import {
  insightSettingsFrom,
  readStoredInsightSettingsText,
  subscribeInsightSettings,
} from './insightSettingsStorage.ts'

export type InsightsInputState =
  { status: 'loading' } | { status: 'error' } | { status: 'ready'; input: InsightsInput }

/**
 * Por quanto tempo a leitura guardada vale. Um lançamento novo aparece nos
 * painéis depois disso, ou na hora se a tela chamar forgetHistory.
 */
export const HISTORY_MAX_AGE_MS = 2 * 60 * 1000

interface Cached {
  at: number
  promise: Promise<LedgerResult<InsightsHistory>>
}

/**
 * Memória por sessão. A chave é a função reload do provedor do ledger, que
 * nasce quando a pessoa entra e some quando ela sai (a moldura logada
 * desmonta): outra conta no mesmo aparelho nunca vê o histórico guardado.
 */
const sessions = new WeakMap<object, Map<string, Cached>>()

/** Esquece o histórico guardado desta sessão (puxar para atualizar). */
export function forgetHistory(session: object): void {
  sessions.delete(session)
}

/** A leitura guardada, se ainda vale; senão uma nova. Erro não fica guardado. */
export function cachedHistory(
  session: object,
  key: string,
  load: () => Promise<LedgerResult<InsightsHistory>>,
  now: number = Date.now(),
): Promise<LedgerResult<InsightsHistory>> {
  let byKey = sessions.get(session)
  if (byKey === undefined) {
    byKey = new Map()
    sessions.set(session, byKey)
  }
  const found = byKey.get(key)
  if (found !== undefined && now - found.at < HISTORY_MAX_AGE_MS) return found.promise
  const entry: Cached = { at: now, promise: load() }
  // Uma leitura por sessão: a de outra chave (outro dia, outro cartão) sai.
  byKey.clear()
  byKey.set(key, entry)
  const own = byKey
  const forget = () => {
    if (own.get(key) === entry) own.delete(key)
  }
  entry.promise = entry.promise.then(
    (result) => {
      if (!result.ok) forget()
      return result
    },
    (): LedgerResult<InsightsHistory> => {
      forget()
      return fail('unknown')
    },
  )
  return entry.promise
}

export function useInsightsInput(): InsightsInputState {
  const gateway = useLedgerGateway()
  const data = useLedgerData()
  const today = toLocalDate(new Date())
  const { accounts } = data
  const ready = data.status === 'ready'
  // O detector de séries só precisa saber quais contas são cartão.
  const cardIds = data.accounts
    .filter((a) => a.kind === 'credit_card')
    .map((a) => a.id)
    .join(',')
  const session = data.reload
  // Gravou algo neste aparelho? A chave muda e a próxima leitura vai ao banco.
  const writes = useSyncExternalStore(subscribeLedgerWrites, ledgerWriteVersion)
  const settingsText = useSyncExternalStore(subscribeInsightSettings, readStoredInsightSettingsText)

  const load = useCallback(async () => {
    // Antes das contas chegarem, não lê nada: sem saber quais são cartão, a
    // leitura sairia incompleta e teria de ser feita de novo.
    if (!ready) return ok(null)
    return cachedHistory(session, `${today}:${cardIds}:${String(writes)}`, () =>
      loadInsightsHistory(gateway, accounts, today),
    )
  }, [gateway, session, today, cardIds, accounts, ready, writes])

  const { result } = useLoad(
    `insights:${today}:${cardIds}:${String(ready)}:${String(writes)}`,
    load,
  )

  return useMemo<InsightsInputState>(() => {
    if (data.status === 'error') return { status: 'error' }
    if (data.status === 'loading' || result === null) return { status: 'loading' }
    if (!result.ok) return { status: 'error' }
    if (result.value === null) return { status: 'loading' }
    try {
      return {
        status: 'ready',
        input: buildInsightsInput({
          today,
          accounts: data.accounts,
          categories: data.categories,
          settings: insightSettingsFrom(data.categories, settingsText),
          ...result.value,
        }),
      }
    } catch {
      // Valor fora do esperado vindo do banco: o core recusa em vez de somar errado.
      return { status: 'error' }
    }
  }, [data.status, data.accounts, data.categories, result, today, settingsText])
}
