/**
 * O que a pessoa decidiu sobre cada série (ADR 0027): "é conta fixa" ou
 * "ignorar". O banco guarda só o hash da chave, nunca o texto: a chave de um
 * Pix é o nome de uma pessoa, e ele não pode sobreviver ao lançamento
 * apagado (LGPD). O id da pessoa entra no hash, para a mesma chave não dar o
 * mesmo hash em contas diferentes.
 */
import type { Sha256Hex } from '../import/hash.ts'
import type { Cadence, Series } from './series.ts'

export const SERIES_STATUSES = ['confirmed', 'ignored'] as const
export type SeriesStatus = (typeof SERIES_STATUSES)[number]

const SERIES_HASH_VERSION = 'series-v1'

export function seriesKeyHash(
  userId: string,
  seriesKey: string,
  sha256Hex: Sha256Hex,
): Promise<string> {
  return sha256Hex([SERIES_HASH_VERSION, userId.toLowerCase(), seriesKey].join('|'))
}

/** Uma decisão gravada (tabela recurring_series). */
export interface StoredSeries {
  id: string
  seriesKey: string
  cadence: Cadence
  status: SeriesStatus
  /** Só na anual confirmada: a última cobrança e o valor dela. */
  anchorOn: string | null
  amountCents: number | null
  /** O lançamento da âncora, para mostrar o nome; null se foi apagado. */
  transactionId: string | null
}

/** Chave "cadência:chave em texto" → decisão, para as séries achadas agora. */
export type SeriesStatusMap = ReadonlyMap<string, StoredSeries>

export function statusKey(cadence: Cadence, seriesKey: string): string {
  return `${cadence}:${seriesKey}`
}

/**
 * Casa as séries achadas com as decisões gravadas: calcula o hash de cada
 * chave achada e procura entre as gravadas.
 */
export async function matchSeriesStatus(
  userId: string,
  found: readonly Pick<Series, 'seriesKey' | 'cadence'>[],
  stored: readonly StoredSeries[],
  sha256Hex: Sha256Hex,
): Promise<Map<string, StoredSeries>> {
  const byHash = new Map(stored.map((s) => [statusKey(s.cadence, s.seriesKey), s]))
  const result = new Map<string, StoredSeries>()
  for (const series of found) {
    const hash = await seriesKeyHash(userId, series.seriesKey, sha256Hex)
    const match = byHash.get(statusKey(series.cadence, hash))
    if (match !== undefined) result.set(statusKey(series.cadence, series.seriesKey), match)
  }
  return result
}
