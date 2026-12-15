/**
 * Formiga 🐜, contas do ano (ADR 0027): 30 dias antes da conta anual que a
 * pessoa confirmou, lembra quanto veio no ano passado. Não relê o histórico:
 * a série confirmada guarda a âncora (dia e valor da última cobrança), e o
 * vencimento é a âncora mais um, dois... anos, o primeiro a partir de hoje.
 * Um aviso por série e por vencimento.
 */
import { nextYearlyDue } from '../recurring/series.ts'
import { addDays } from '../time.ts'
import type { AlertPayload } from './payload.ts'
import { normalizeLocalTime } from './schedule.ts'
import type { MonitorInput, MonitorRule } from './types.ts'

export const ANNUAL_NOTICE_DAYS = 30

export function annualBills(
  input: MonitorInput,
  rule: MonitorRule,
): { dedupeKey: string; payload: AlertPayload }[] {
  const today = input.now.date
  const afterHour = input.now.time >= normalizeLocalTime(rule.localTime)
  return (input.recurringSeries ?? []).flatMap((series) => {
    const { anchorOn, amountCents } = series
    if (series.cadence !== 'yearly' || series.status !== 'confirmed') return []
    if (anchorOn === null || amountCents === null || amountCents <= 0) return []
    const dueOn = nextYearlyDue(anchorOn, today)
    const noticeOn = addDays(dueOn, -ANNUAL_NOTICE_DAYS)
    if (today < noticeOn || (today === noticeOn && !afterHour)) return []
    return [
      {
        dedupeKey: `annual:${series.id}:${dueOn}`,
        payload: {
          type: 'annual_bill' as const,
          seriesId: series.id,
          transactionId: series.transactionId,
          amountCents,
          lastOn: anchorOn,
          dueOn,
        },
      },
    ]
  })
}
