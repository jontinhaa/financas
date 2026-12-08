/**
 * Coruja: cobrança possivelmente repetida (ADR 0009). Duas saídas da mesma
 * conta, com o mesmo valor, a mesma descrição (pela chave das regras, que
 * ignora data, código e prefixo do banco) e até 3 dias de diferença.
 *
 * Fica de fora, para não virar ruído:
 * - transferência e parcelas da mesma compra;
 * - lote: três ou mais iguais em poucos dias (o café de todo dia, a corrida
 *   de aplicativo repetida) é hábito, não cobrança repetida;
 * - hábito: a mesma compra em 2 ou mais outros dias nos 30 dias antes do par.
 *   A assinatura mensal cobrada duas vezes continua sendo pega.
 * Só olha os últimos dias, para a primeira rodada não acordar o histórico.
 */
import { DUPLICATE_WINDOW_DAYS } from '../import/duplicates.ts'
import { normalizeText, ruleKeyOf } from '../import/normalize.ts'
import { addDays } from '../time.ts'
import type { DuplicateChargePayload } from './payload.ts'
import { recentFrom } from './schedule.ts'
import type { MonitorInput, MonitorTransaction } from './types.ts'

/** Quantos dias antes do par a Coruja olha para saber se a compra é hábito. */
export const HABIT_LOOKBACK_DAYS = 30
/** Em quantos outros dias a mesma compra precisa aparecer para ser hábito. */
export const HABIT_MIN_DAYS = 2

export interface DuplicateChargeFinding {
  dedupeKey: string
  payload: DuplicateChargePayload
}

function descriptionKey(description: string): string | null {
  const key = ruleKeyOf(description) ?? normalizeText(description)
  return key === '' ? null : key
}

function dayNumber(date: string): number {
  const [y = 0, m = 1, d = 1] = date.split('-').map(Number)
  return Date.UTC(y, m - 1, d) / 86_400_000
}

function sameInstallmentGroup(a: MonitorTransaction, b: MonitorTransaction) {
  return a.installmentGroupId !== null && a.installmentGroupId === b.installmentGroupId
}

export function duplicateCharges(input: MonitorInput): DuplicateChargeFinding[] {
  const today = input.now.date
  const recent = recentFrom(today)
  const lookFrom = addDays(recent, -(DUPLICATE_WINDOW_DAYS + HABIT_LOOKBACK_DAYS))

  const groups = new Map<string, MonitorTransaction[]>()
  for (const t of input.transactions) {
    if (t.amountCents >= 0 || t.transferId !== null) continue
    if (t.occurredOn < lookFrom || t.occurredOn > today) continue
    const key = descriptionKey(t.description)
    if (key === null) continue
    const groupKey = `${t.accountId}|${String(t.amountCents)}|${key}`
    const list = groups.get(groupKey)
    if (list === undefined) groups.set(groupKey, [t])
    else list.push(t)
  }

  const findings = new Map<string, DuplicateChargeFinding>()
  for (const list of groups.values()) {
    for (const later of list) {
      if (later.occurredOn < recent) continue
      const day = dayNumber(later.occurredOn)
      // Os iguais perto deste (3 dias para cada lado): só um par conta.
      const near = list.filter(
        (t) => Math.abs(dayNumber(t.occurredOn) - day) <= DUPLICATE_WINDOW_DAYS,
      )
      if (near.length !== 2) continue
      const [a, b] = near.sort(
        (x, y) => x.occurredOn.localeCompare(y.occurredOn) || x.id.localeCompare(y.id),
      )
      if (a === undefined || b === undefined || sameInstallmentGroup(a, b)) continue
      const first = dayNumber(a.occurredOn)
      const habitDays = new Set(
        list
          .filter((t) => {
            const d = dayNumber(t.occurredOn)
            return d < first && d >= first - HABIT_LOOKBACK_DAYS
          })
          .map((t) => t.occurredOn),
      )
      if (habitDays.size >= HABIT_MIN_DAYS) continue
      const [low, high] = [a.id, b.id].sort()
      const dedupeKey = `dup:${low ?? ''}:${high ?? ''}`
      findings.set(dedupeKey, {
        dedupeKey,
        payload: {
          type: 'duplicate_charge',
          accountId: b.accountId,
          amountCents: -b.amountCents,
          transactions: [
            { id: a.id, occurredOn: a.occurredOn },
            { id: b.id, occurredOn: b.occurredOn },
          ],
        },
      })
    }
  }
  return [...findings.values()].sort((x, y) => x.dedupeKey.localeCompare(y.dedupeKey))
}
