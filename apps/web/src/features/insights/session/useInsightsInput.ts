/**
 * Carrega o histórico inteiro e monta a entrada dos painéis (plano dos
 * painéis, seção 3.5; ADR 0035). A leitura usa um método próprio do
 * LedgerGateway (só as colunas do InsightRow, em páginas de 1000) e fica
 * guardada na memória enquanto a moldura logada existir: trocar de painel não
 * lê o banco de novo. Os ajustes vêm do localStorage.
 */
import {
  detectSeries,
  statusKey,
  toLocalDate,
  type InsightRow,
  type InsightsInput,
  type LocalDate,
  type RecurringDecision,
} from '@financas/core'
import { useCallback, useMemo, useSyncExternalStore } from 'react'

import { useLoad } from '../../../lib/useLoad.ts'
import type { LedgerGateway } from '../../ledger/data/ledgerGateway.ts'
import { fail, ok, type LedgerResult } from '../../ledger/domain/errors.ts'
import type { Reimbursement } from '../../ledger/domain/types.ts'
import { ledgerWriteVersion, subscribeLedgerWrites } from '../../ledger/session/ledgerWrites.ts'
import { useLedgerData, useLedgerGateway } from '../../ledger/session/useLedger.ts'
import { buildInsightsInput, toSeriesRows } from '../domain/buildInsightsInput.ts'
import {
  insightSettingsFrom,
  readStoredInsightSettingsText,
  subscribeInsightSettings,
} from './insightSettingsStorage.ts'

export type InsightsInputState =
  { status: 'loading' } | { status: 'error' } | { status: 'ready'; input: InsightsInput }

export interface InsightsHistory {
  rows: InsightRow[]
  reimbursements: Reimbursement[]
  recurring: RecurringDecision[]
}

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

/**
 * Casa as séries achadas no histórico com as decisões gravadas (em hash).
 * A chave em texto fica só na memória (ADR 0027).
 */
async function resolveRecurring(
  gateway: LedgerGateway,
  rows: readonly InsightRow[],
  cardIds: readonly string[],
  today: LocalDate,
): Promise<LedgerResult<RecurringDecision[]>> {
  const stored = await gateway.listSeriesDecisions()
  if (!stored.ok) return stored
  if (stored.value.length === 0) return ok([])
  const byHash = new Map(stored.value.map((d) => [statusKey(d.cadence, d.seriesKey), d]))
  const decisions: RecurringDecision[] = []
  for (const series of detectSeries(toSeriesRows(rows, cardIds), today)) {
    const hash = await gateway.hashSeriesKey(series.seriesKey)
    if (!hash.ok) return hash
    const match = byHash.get(statusKey(series.cadence, hash.value))
    if (match !== undefined) {
      decisions.push({ seriesKey: series.seriesKey, cadence: series.cadence, status: match.status })
    }
  }
  return ok(decisions)
}

export async function loadInsightsHistory(
  gateway: LedgerGateway,
  cardIds: readonly string[],
  today: LocalDate,
): Promise<LedgerResult<InsightsHistory>> {
  const [rows, reimbursements] = await Promise.all([
    gateway.listInsightRows(),
    gateway.listReimbursements(),
  ])
  if (!rows.ok) return rows
  if (!reimbursements.ok) return reimbursements
  const recurring = await resolveRecurring(gateway, rows.value, cardIds, today)
  if (!recurring.ok) return recurring
  return ok({
    rows: rows.value,
    reimbursements: reimbursements.value,
    recurring: recurring.value,
  })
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
    const cards = cardIds === '' ? [] : cardIds.split(',')
    return cachedHistory(session, `${today}:${cardIds}:${String(writes)}`, () =>
      loadInsightsHistory(gateway, cards, today),
    )
  }, [gateway, session, today, cardIds, ready, writes])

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
