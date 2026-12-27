/**
 * "Isso foi entre as minhas contas" (falha C): o extrato traz a saída de um
 * banco e a entrada de outro como gasto e receita. Aqui as duas viram uma
 * transferência; se só uma ponta existe, o app cria a outra.
 */
import { addDays } from '@financas/core'

import type { LedgerGateway } from '../ledger/data/ledgerGateway.ts'
import { ok, type LedgerResult } from '../ledger/domain/errors.ts'
import type { Transaction } from '../ledger/domain/types.ts'

/** O dinheiro pode cair dias depois (boleto da fatura, fim de semana). */
export const PAIR_WINDOW_DAYS = 5

/** A ponta que falta, na conta escolhida: valor oposto, a mais perto no tempo. */
export function findOtherLeg(
  rows: readonly Transaction[],
  t: Transaction,
  accountId: string,
): Transaction | null {
  const from = addDays(t.occurredOn, -PAIR_WINDOW_DAYS)
  const to = addDays(t.occurredOn, PAIR_WINDOW_DAYS)
  const distance = (row: Transaction) =>
    Math.abs(Date.parse(row.occurredOn) - Date.parse(t.occurredOn))
  let best: Transaction | null = null
  for (const row of rows) {
    if (row.accountId !== accountId || row.amountCents !== -t.amountCents) continue
    if (row.transferId !== null || row.installment !== null) continue
    if (row.occurredOn < from || row.occurredOn > to) continue
    if (best === null || distance(row) < distance(best)) best = row
  }
  return best
}

/**
 * `key` vem da tela aberta: se a rede cair no meio e a pessoa tentar de novo, a
 * ponta criada é a mesma (ADR 0043). Se juntar falhar, ela sai.
 */
export async function turnIntoTransfer(
  gateway: LedgerGateway,
  {
    transaction: t,
    accountId,
    other,
    key,
  }: { transaction: Transaction; accountId: string; other: Transaction | null; key: string },
): Promise<LedgerResult<{ transferId: string; created: boolean }>> {
  let otherId = other?.id ?? null
  if (otherId === null) {
    const created = await gateway.createTransaction(
      {
        accountId,
        categoryId: null,
        amountCents: -t.amountCents,
        occurredOn: t.occurredOn,
        description: t.description,
      },
      key,
    )
    if (!created.ok) return created
    otherId = created.value.id
  }
  const paired = await gateway.pairAsTransfer(t.id, otherId)
  if (!paired.ok) {
    if (other === null) await gateway.cancelCreate('transaction', key)
    return paired
  }
  return ok({ transferId: paired.value, created: other === null })
}
