/**
 * "Quanto posso gastar por dia?" e o saldo dos próximos dias.
 *
 * O saldo de hoje engana: parte dele já tem dono. A linha soma, dia a dia, só o
 * que já está marcado ou se repete de verdade (upcoming). O dinheiro livre é o
 * ponto mais baixo dessa linha, menos o que está separado para planos: gastar
 * isso hoje não faz faltar em nenhum dia à frente. Gasto novo não é adivinhado.
 */
import type { UpcomingItem } from '../dashboard/upcoming.ts'
import { lastDayOf } from '../card/cycle.ts'
import { monthOf } from '../ledger/month.ts'
import { assertCents, sumCents, type Cents } from '../money.ts'
import { addDays, type LocalDate } from '../time.ts'

/** Dias à frente da conta: um mês inteiro e folga, para sempre alcançar o próximo salário. */
export const TRAIL_DAYS = 35
/** Entrada menor que isto da maior não é "o próximo dinheiro": é troco. */
const MAIN_INCOME_PERCENT = 30

export interface TrailDay {
  on: LocalDate
  /** Saldo no fim do dia. */
  cents: Cents
  items: UpcomingItem[]
}

export interface FreeMoney {
  trail: TrailDay[]
  /** O dia mais baixo da linha. */
  lowest: { on: LocalDate; cents: Cents }
  /** O primeiro dia em que o saldo fica negativo; null = nenhum. */
  shortOn: LocalDate | null
  /** A próxima entrada que importa; null = nenhuma marcada nem repetida. */
  nextIncome: UpcomingItem | null
  /** Até quando o dinheiro precisa durar: a véspera da entrada ou o fim do mês. */
  until: LocalDate
  /** Dias de hoje até `until`, os dois incluídos. */
  days: number
  /** O que dá para gastar até lá. Negativo = o que falta. */
  freeCents: Cents
  /** `freeCents` por dia, para baixo; zero quando falta. */
  perDayCents: Cents
}

export function freeMoney({
  today,
  cashCents,
  guardedCents,
  items,
}: {
  today: LocalDate
  /** Saldo de hoje nas contas que não são cartão. */
  cashCents: Cents
  /** Separado para planos de compra. */
  guardedCents: Cents
  /** O que entra e sai destas mesmas contas, de hoje até TRAIL_DAYS à frente (upcoming). */
  items: readonly UpcomingItem[]
}): FreeMoney {
  assertCents(cashCents, 'saldo')
  assertCents(guardedCents, 'separado')
  const trail: TrailDay[] = []
  let cents = cashCents
  for (let i = 0; i <= TRAIL_DAYS; i++) {
    const on = addDays(today, i)
    const ofDay = items.filter((item) => item.on === on)
    cents = sumCents([cents, ...ofDay.map((x) => x.amountCents)])
    trail.push({ on, cents, items: ofDay })
  }
  const lowest = trail.reduce((min, day) => (day.cents < min.cents ? day : min))

  const incomes = items.filter((i) => i.amountCents > 0 && i.on > today && i.transfer !== true)
  const biggest = Math.max(0, ...incomes.map((i) => i.amountCents))
  const nextIncome =
    incomes
      .filter((i) => i.amountCents * 100 >= biggest * MAIN_INCOME_PERCENT)
      .sort((a, b) => (a.on < b.on ? -1 : a.on > b.on ? 1 : b.amountCents - a.amountCents))[0] ??
    null
  const month = monthOf(today)
  const until =
    nextIncome === null
      ? `${month}-${String(lastDayOf(month)).padStart(2, '0')}`
      : addDays(nextIncome.on, -1)
  const days = Math.max(1, daysBetween(today, until) + 1)
  const freeCents = sumCents([lowest.cents, -guardedCents])
  return {
    trail,
    lowest: { on: lowest.on, cents: lowest.cents },
    shortOn: trail.find((d) => d.cents < 0)?.on ?? null,
    nextIncome,
    until,
    days,
    freeCents,
    perDayCents: freeCents <= 0 ? 0 : Math.floor(freeCents / days),
  }
}

/** Quantos dias depois do período ainda valem um aviso. */
const RIGHT_AFTER_DAYS = 7

/**
 * As faturas que vencem logo depois de `until`: o dinheiro livre não as desconta,
 * porque quem paga pode ser a entrada que chega. Sem dizer, "livre por dia" parece
 * convite para chegar lá zerado (ADR 0053): por isso freeChoices dá os dois valores. A que já pesa no ponto mais baixo
 * está descontada e fica de fora.
 */
export function billsRightAfter(free: FreeMoney): UpcomingItem[] {
  if (free.nextIncome === null) return []
  const last = addDays(free.until, RIGHT_AFTER_DAYS)
  return free.trail
    .filter((d) => d.on > free.until && d.on <= last && d.on > free.lowest.on)
    .flatMap((d) => d.items)
    .filter((i) => i.source === 'statement' && i.amountCents < 0)
    .sort((a, b) => a.amountCents - b.amountCents)
}

/**
 * Com fatura logo depois da entrada, há duas respostas certas (ADR 0055): guardar o
 * dinheiro dela já, ou deixar que a próxima entrada pague. `plain` = não há essa fatura.
 */
export type FreeKind = 'plain' | 'keeping' | 'leaving'

/** O que o app mostra nesse caso, em toda tela: tirar um dos dois daqui muda todas. */
export const FREE_KINDS: readonly FreeKind[] = ['keeping', 'leaving']

export interface FreeChoice {
  kind: FreeKind
  /** O que dá para gastar até `until`. Negativo = o que falta. */
  freeCents: Cents
  perDayCents: Cents
}

/** As respostas de "quanto posso gastar por dia"; com `spentCents`, depois de gastar isso hoje. */
export function freeChoices(free: FreeMoney, spentCents: Cents = 0): FreeChoice[] {
  assertCents(spentCents, 'gasto')
  const bills = sumCents(billsRightAfter(free).map((b) => -b.amountCents))
  const choice = (kind: FreeKind, guarded: Cents): FreeChoice => {
    const freeCents = sumCents([free.freeCents, -spentCents, -guarded])
    return {
      kind,
      freeCents,
      perDayCents: freeCents <= 0 ? 0 : Math.floor(freeCents / free.days),
    }
  }
  if (bills === 0) return [choice('plain', 0)]
  return FREE_KINDS.map((kind) => choice(kind, kind === 'keeping' ? bills : 0))
}

function daysBetween(from: LocalDate, to: LocalDate): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000)
}
