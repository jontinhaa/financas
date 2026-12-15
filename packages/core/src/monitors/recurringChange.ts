/**
 * Boto 🐬, contas que voltam (ADR 0027): avisa quando uma cobrança mensal
 * sobe de preço e quando algo cobra pela segunda vez um mês depois da
 * primeira ("foi teste grátis?"). Lê só a janela dos vigias (uns 4 meses),
 * que basta para três cobranças mensais.
 *
 * Série ignorada não avisa. Série já marcada como conta fixa não é "nova",
 * mas ainda avisa se subir. Só a cobrança recente avisa: importar um extrato
 * antigo não acorda aumento de meses atrás.
 */
import type { Sha256Hex } from '../import/hash.ts'
import { detectSeries, type SeriesRow } from '../recurring/series.ts'
import { matchSeriesStatus, statusKey, type SeriesStatusMap } from '../recurring/status.ts'
import { addDays } from '../time.ts'
import type { AlertPayload } from './payload.ts'
import type { MonitorInput } from './types.ts'

interface Finding {
  dedupeKey: string
  payload: AlertPayload
}

/** Até quantos dias depois da cobrança o aviso ainda vale. */
export const RECURRING_RECENT_DAYS = 35

export function seriesRowsOf(input: MonitorInput): SeriesRow[] {
  const cards = new Set(input.cardAccountIds ?? [])
  return input.transactions.map((t) => ({
    id: t.id,
    accountId: t.accountId,
    occurredOn: t.occurredOn,
    amountCents: t.amountCents,
    description: t.description,
    transferId: t.transferId,
    installmentGroupId: t.installmentGroupId,
    onCard: cards.has(t.accountId),
  }))
}

/** Casa as séries da janela com as decisões gravadas (hash assíncrono). */
export async function withSeriesStatus(
  input: MonitorInput,
  userId: string,
  sha256Hex: Sha256Hex,
): Promise<MonitorInput> {
  const stored = input.recurringSeries ?? []
  if (stored.length === 0) return { ...input, seriesStatus: new Map() }
  const found = detectSeries(seriesRowsOf(input), input.now.date)
  return {
    ...input,
    seriesStatus: await matchSeriesStatus(userId, found, stored, sha256Hex),
  }
}

export function recurringChanges(input: MonitorInput): Finding[] {
  const today = input.now.date
  const recent = addDays(today, -RECURRING_RECENT_DAYS)
  const status: SeriesStatusMap = input.seriesStatus ?? new Map()
  return detectSeries(seriesRowsOf(input), today).flatMap((series): Finding[] => {
    if (series.cadence !== 'monthly' || series.last.occurredOn < recent) return []
    const decided = status.get(statusKey(series.cadence, series.seriesKey))
    if (decided?.status === 'ignored') return []
    const change = series.priceChange
    if (change !== null) {
      return [
        {
          dedupeKey: `rprice:${change.to.id}`,
          payload: {
            type: 'recurring_change' as const,
            change: 'price' as const,
            transactionId: change.to.id,
            previousTransactionId: change.from.id,
            amountCents: change.to.amountCents,
            previousAmountCents: change.from.amountCents,
            nextOn: series.nextOn,
          },
        },
      ]
    }
    const [first, second] = series.charges
    if (!series.isNew || decided !== undefined || first === undefined || second === undefined) {
      return []
    }
    if (series.nextOn <= today) return []
    return [
      {
        dedupeKey: `rnew:${first.id}`,
        payload: {
          type: 'recurring_change' as const,
          change: 'new' as const,
          transactionId: second.id,
          previousTransactionId: first.id,
          amountCents: second.amountCents,
          previousAmountCents: first.amountCents,
          nextOn: series.nextOn,
        },
      },
    ]
  })
}
