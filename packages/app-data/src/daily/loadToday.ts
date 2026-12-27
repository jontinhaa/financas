/**
 * O "hoje" do app: quanto dá para gastar por dia, como o saldo anda nos
 * próximos dias e o próximo passo. O cálculo é todo do core; aqui só se lê.
 */
import {
  balancesByAccount,
  cardStatements,
  freeMoney,
  isWishOpen,
  nextStep,
  shiftMonth,
  sumCents,
  TRAIL_DAYS,
  monthOf,
  type Cents,
  type FreeMoney,
  type LocalDate,
  type NextStep,
  type NextStepInput,
} from '@financas/core'
import { useCallback } from 'react'

import { isCardAccount, statementInput } from '../card/session/useCardEntries.ts'
import { loadUpcoming } from '../dashboard/session/useUpcoming.ts'
import type { LedgerGateway } from '../ledger/data/ledgerGateway.ts'
import { ok, type LedgerResult } from '../ledger/domain/errors.ts'
import type { Account } from '../ledger/domain/types.ts'
import { useLedgerData, useLedgerGateway } from '../ledger/session/useLedger.ts'
import { useLoad } from '../lib/useLoad.ts'
import type { PlansData } from '../plans/session/loadPlans.ts'
import { countToReview } from '../review/leftovers.ts'

export interface Today {
  /** Saldo das contas do dia a dia, a base do dinheiro livre. */
  cashCents: Cents
  /** Na poupança: é reserva, fica fora do "livre por dia". */
  savedCents: Cents
  /** null = nenhuma conta fora o cartão: não há saldo para dividir. */
  free: FreeMoney | null
  step: NextStep
  /** O que decidiu o passo, para a tela juntar os planos quando eles chegarem (withPlans). */
  stepInput: NextStepInput
}

/**
 * O que os planos têm a dizer no próximo passo: o primeiro que já dá para
 * comprar e o primeiro combinado que ainda não foi separado neste mês.
 */
export function planSteps(plans: PlansData): Pick<NextStepInput, 'readyPlan' | 'setAside'> {
  const month = monthOf(plans.today)
  const ready = plans.items.find((i) => i.evaluation.verdict === 'buy_now')
  const aside = plans.items.flatMap((item) => {
    const { contribution } = item.evaluation
    if (!plans.available || contribution?.chosenCents == null) return []
    const done = sumCents(
      item.deposits.filter((d) => monthOf(d.happenedOn) === month).map((d) => d.amountCents),
    )
    const cents = Math.min(
      sumCents([contribution.chosenCents, -done]),
      contribution.setAsideNowCents,
    )
    return cents > 0 ? [{ id: item.wish.id, title: item.wish.title, cents }] : []
  })
  return {
    readyPlan: ready === undefined ? null : { id: ready.wish.id, title: ready.wish.title },
    setAside: aside[0] ?? null,
  }
}

export const withPlans = (today: Today, plans: PlansData): NextStep =>
  nextStep({ ...today.stepInput, ...planSteps(plans) })

/** Dias do mês novo em que ainda faz sentido lembrar de fechar o anterior. */
const CLOSE_REMINDER_DAYS = 7

export async function loadToday(
  gateway: LedgerGateway,
  {
    accounts,
    today,
    refusedEntries = 0,
  }: { accounts: readonly Account[]; today: LocalDate; refusedEntries?: number },
): Promise<LedgerResult<Today>> {
  const active = accounts.filter((a) => a.archivedAt === null)
  const money = active.filter((a) => a.kind !== 'credit_card')
  const daily = money.filter((a) => a.kind !== 'savings')
  // Só com poupança, é dela que a pessoa gasta.
  const cash = daily.length === 0 ? money : daily
  const cards = active.filter(isCardAccount)
  const lastMonth = shiftMonth(monthOf(today), -1)
  const [amounts, upcoming, cardRows, pending, first, noted, wishes, book] = await Promise.all([
    gateway.listAllAmounts(today),
    loadUpcoming(gateway, { accounts, today, days: TRAIL_DAYS, withIncome: true }),
    gateway.listAccountTransactions(cards.map((c) => c.id)),
    countToReview(gateway),
    gateway.firstTransactionDate(),
    gateway.getMonthFocus(monthOf(today)),
    gateway.listWishes(),
    gateway.getPlanBook(),
  ])
  if (!amounts.ok) return amounts
  if (!upcoming.ok) return upcoming
  if (!cardRows.ok) return cardRows
  // Sem saber o que está separado, o "livre por dia" sairia maior que a verdade.
  if (!wishes.ok) return wishes
  if (!book.ok) return book

  const balances = balancesByAccount(accounts, amounts.value)
  const balanceOf = (list: readonly Account[]) => sumCents(list.map((a) => balances.get(a.id) ?? 0))
  const cashCents = balanceOf(cash)
  const savedCents = sumCents([balanceOf(money), -cashCents])
  // O separado para planos sai do livre, mas só a parte que não está na poupança.
  const open = new Set(wishes.value.filter((w) => isWishOpen(w.status)).map((w) => w.id))
  const deposits = book.value.deposits.filter((d) => open.has(d.wishId))
  const guardedCents = Math.max(
    sumCents([...deposits.map((d) => d.amountCents), -Math.max(savedCents, 0)]),
    0,
  )
  // A mesma conta dos dois lados: o que entra na poupança não é dinheiro do dia a dia.
  const cashIds = new Set(cash.map((a) => a.id))
  const items = upcoming.value.items.filter(
    (i) => i.accountId === undefined || cashIds.has(i.accountId),
  )
  const free = cash.length === 0 ? null : freeMoney({ today, cashCents, guardedCents, items })
  const overdue = cards.flatMap((card) =>
    cardStatements(statementInput(card, cardRows.value, today))
      .filter((s) => s.status === 'overdue')
      .map((s) => ({
        accountId: card.id,
        name: card.name,
        cents: s.remainingCents,
        dueOn: s.dueOn,
      })),
  )
  // Fechar o mês termina com um foco combinado: com ele, já foi feito.
  const canClose =
    Number(today.slice(8, 10)) <= CLOSE_REMINDER_DAYS &&
    first.ok &&
    first.value !== null &&
    monthOf(first.value) <= lastMonth &&
    noted.ok &&
    noted.value === null
  const stepInput: NextStepInput = {
    today,
    refusedEntries,
    overdue,
    free,
    pendingReview: pending.ok ? pending.value : 0,
    monthToClose: canClose ? lastMonth : null,
    readyPlan: null,
    setAside: null,
  }
  return ok({ cashCents, savedCents, free, step: nextStep(stepInput), stepInput })
}

export function useToday(today: LocalDate, refusedEntries: number): LedgerResult<Today> | null {
  const gateway = useLedgerGateway()
  const { status, accounts } = useLedgerData()
  const load = useCallback(
    () => loadToday(gateway, { accounts, today, refusedEntries }),
    [gateway, accounts, today, refusedEntries],
  )
  const { result } = useLoad(`hoje:${status}:${today}:${String(refusedEntries)}`, load)
  return status === 'loading' ? null : result
}
