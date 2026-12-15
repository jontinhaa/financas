/**
 * Morcego 🦇, dinheiro que escapou (ADR 0027): juros, multa, tarifa,
 * anuidade e encargos assim que aparecem. IOF só entra na soma do Raio-X.
 * Olha só os últimos dias: importar um ano de extrato não vira dezenas de
 * avisos. Um aviso por lançamento.
 */
import { feeKind } from '../recurring/fees.ts'
import { ALERTED_FEE_KINDS, type AlertPayload } from './payload.ts'
import { recentFrom } from './schedule.ts'
import type { MonitorInput } from './types.ts'

const alerted = new Set<string>(ALERTED_FEE_KINDS)

export function feesSpotted(input: MonitorInput): { dedupeKey: string; payload: AlertPayload }[] {
  const today = input.now.date
  const from = recentFrom(today)
  return input.transactions.flatMap((t) => {
    if (t.amountCents >= 0 || t.transferId !== null) return []
    if (t.occurredOn < from || t.occurredOn > today) return []
    const kind = feeKind(t.description)
    if (kind === null || kind === 'iof' || !alerted.has(kind)) return []
    return [
      {
        dedupeKey: `fee:${t.id}`,
        payload: {
          type: 'fee_spotted' as const,
          transactionId: t.id,
          kind,
          amountCents: -t.amountCents,
          occurredOn: t.occurredOn,
        },
      },
    ]
  })
}
