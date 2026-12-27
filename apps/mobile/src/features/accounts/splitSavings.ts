import type { Account } from '@financas/app-data/ledger/domain/types.ts'
import { sumCents, type Cents } from '@financas/core'

/**
 * O saldo de hoje separado em dinheiro do dia e poupança, igual ao livre por dia (ADR
 * 0053). Quem só tem poupança gasta dela: aí ela é o dinheiro do dia.
 */
export function splitSavings(
  accounts: readonly Account[],
  balances: ReadonlyMap<string, Cents>,
): { spendCents: Cents; savedCents: Cents } {
  const money = accounts.filter((a) => a.kind !== 'credit_card')
  const daily = money.filter((a) => a.kind !== 'savings')
  const total = (list: readonly Account[]) => sumCents(list.map((a) => balances.get(a.id) ?? 0))
  const spendCents = total(daily.length === 0 ? money : daily)
  return { spendCents, savedCents: sumCents([total(money), -spendCents]) }
}
