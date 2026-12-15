/**
 * Preguiça 🦥, a geladeira de desejos (ADR 0026): no dia marcado, depois da
 * hora da regra, pergunta se a pessoa ainda quer. Um aviso por desejo e por
 * dia marcado: a chave inclui o remindOn.
 *
 * Desejo com o dia marcado há mais de WISH_CATCH_UP_DAYS dias não gera aviso:
 * assim, quando a retenção apaga o aviso antigo (180 dias), a pergunta não
 * volta.
 */
import { addDays } from '../time.ts'
import type { AlertPayload } from './payload.ts'
import { normalizeLocalTime } from './schedule.ts'
import type { MonitorInput, MonitorRule } from './types.ts'

export const WISH_CATCH_UP_DAYS = 30

export function wishChecks(
  input: MonitorInput,
  rule: MonitorRule,
): { dedupeKey: string; payload: AlertPayload }[] {
  const today = input.now.date
  const oldest = addDays(today, -WISH_CATCH_UP_DAYS)
  const afterHour = input.now.time >= normalizeLocalTime(rule.localTime)
  return (input.wishes ?? [])
    .filter((w) => w.amountCents > 0 && w.remindOn >= oldest)
    .filter((w) => w.remindOn < today || (w.remindOn === today && afterHour))
    .map((w) => ({
      dedupeKey: `wish:${w.id}:${w.remindOn}`,
      payload: {
        type: 'wish_check' as const,
        wishId: w.id,
        amountCents: w.amountCents,
        remindOn: w.remindOn,
      },
    }))
}
