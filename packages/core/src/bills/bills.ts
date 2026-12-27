/**
 * Contas a pagar (ADR 0048): os vencimentos de uma conta cadastrada e em que
 * pé está cada um. A pessoa diz "paguei", ou a cobrança que chegou diz por ela,
 * quando não há dúvida de que é a mesma: a que ela ligou à conta, ou a de mesmo
 * nome e valor, perto do dia. O que só se parece vira pergunta (ADR 0051).
 */
import { addMonthsClamped } from '../card/cycle.ts'
import type { Cents } from '../money.ts'
import { seriesKeyOf } from '../recurring/series.ts'
import { addDays, type LocalDate } from '../time.ts'

export const BILL_CADENCES = ['once', 'monthly', 'yearly'] as const
export type BillCadence = (typeof BILL_CADENCES)[number]
export const BILL_NAME_MAX_LENGTH = 60

/** A cobrança pode vir até tantos dias antes ou depois do vencimento. */
export const BILL_MATCH_DAYS = 10
/** Atrasada há mais que isto: não assombra mais a lista nem o dinheiro livre. */
export const BILL_LATE_DAYS = 31
/** Pagamentos que formam o valor de sempre da conta que varia. */
const TYPICAL_PAYMENTS = 3
/** Fim de segurança: a conta mais longa que cabe na data aceita pelo banco. */
const MAX_STEPS = 1300

export interface Bill {
  id: string
  name: string
  /** Positivo: quanto costuma ser. */
  amountCents: Cents
  varies: boolean
  cadence: BillCadence
  firstDueOn: LocalDate
  endsOn: LocalDate | null
  categoryId: string | null
  accountId: string | null
  /** Hash da chave da série (seriesKeyHash); null = não ligada ao extrato. */
  seriesKey: string | null
  /** Cobranças que a pessoa já disse que não são esta conta (hash da série). */
  otherSeries?: readonly string[]
}

/** 'open': a pessoa disse que não está paga. O app não reconhece mais nada sozinho naquele vencimento. */
export type BillPaymentStatus = 'paid' | 'skipped' | 'open'

export interface BillPayment {
  billId: string
  dueOn: LocalDate
  status: BillPaymentStatus
  transactionId: string | null
}

/** Uma saída que pode ter pago uma conta. */
export interface BillCharge {
  id: string
  occurredOn: LocalDate
  /** Positivo. */
  amountCents: Cents
  /** Hash da chave da série dela. */
  seriesKey: string | null
  /** A mesma chave em texto (seriesKeyOf da descrição); fica só na memória. */
  nameKey?: string | null
  accountId?: string
}

export type BillState = 'paid' | 'skipped' | 'late' | 'due'

export interface BillDue {
  bill: Bill
  dueOn: LocalDate
  state: BillState
  /** Paga: quanto saiu. Em aberto: quanto deve ser. */
  amountCents: Cents
  /** Conta que varia e ainda não foi paga. */
  estimated: boolean
  charge: BillCharge | null
  /** A pessoa marcou; false = o app reconheceu a cobrança sozinho. */
  marked: boolean
}

/** Os vencimentos de uma conta entre duas datas, incluídas. */
export function billDates(
  bill: Pick<Bill, 'cadence' | 'firstDueOn' | 'endsOn'>,
  from: LocalDate,
  to: LocalDate,
): LocalDate[] {
  const step = bill.cadence === 'yearly' ? 12 : 1
  const dates: LocalDate[] = []
  for (let n = 0; n < MAX_STEPS; n++) {
    const on = n === 0 ? bill.firstDueOn : addMonthsClamped(bill.firstDueOn, n * step)
    if (on > to || (bill.endsOn !== null && on > bill.endsOn)) break
    if (on >= from) dates.push(on)
    if (bill.cadence === 'once') break
  }
  return dates
}

export interface BillsInput {
  bills: readonly Bill[]
  payments: readonly BillPayment[]
  /** Saídas do período e de um pouco antes, com o hash de cada uma. */
  charges: readonly BillCharge[]
  today: LocalDate
  from: LocalDate
  to: LocalDate
}

/** Distância do dia da conta para a cobrança de outro nome merecer a pergunta. */
const GUESS_DAYS = 3
/** Vezes que ela já veio igual, para perguntar antes do primeiro vencimento. */
const GUESS_TIMES = 2
/** Com o valor mudando, só o costume diz: tantos meses, e até esta distância do valor. */
const GUESS_ALIKE_TIMES = 3
const GUESS_ALIKE_PERCENT = 30
/** Cobrança ligada pela pessoa, com valor fixo: até quanto pode variar e ainda ser a conta. */
const LINKED_SLACK = 0.25

/** Toda semana, ou duas no mês: não é a conta do mês. */
const oncePerMonth = (list: readonly BillCharge[]) =>
  new Set(list.map((c) => c.occurredOn.slice(0, 7))).size === list.length

const isAlike = (bill: Bill, cents: Cents) =>
  Math.abs(cents - bill.amountCents) * 100 <= bill.amountCents * GUESS_ALIKE_PERCENT

/**
 * A pessoa cadastra "Internet", e o extrato traz o nome da operadora. Só ela sabe
 * se são a mesma: isto devolve a pergunta a fazer (id da conta → a cobrança mais
 * nova), nunca um pagamento. Pergunta quando um nome só veio com o mesmo valor, na
 * mesma conta e perto do dia, no máximo uma vez por mês, e já se repetiu ou caiu
 * num vencimento da conta. Dois nomes que servem: não escolhe.
 */
export function guessBillSeries(
  bills: readonly Bill[],
  charges: readonly BillCharge[],
  payments: readonly BillPayment[] = [],
): Map<string, BillCharge> {
  const asked = new Map<string, BillCharge>()
  const names = new Set(bills.map((b) => seriesKeyOf(b.name)))
  const linked = new Set(bills.flatMap((b) => b.seriesKey ?? []))
  const used = new Set(payments.flatMap((p) => p.transactionId ?? []))
  const taken = new Set<string>()
  for (const bill of bills) {
    if (bill.seriesKey !== null) continue
    // Já aparece com o próprio nome: não há o que perguntar.
    if (charges.some((c) => pays(bill, c))) continue
    const found = new Map<string, BillCharge[]>()
    for (const c of charges) {
      if (c.nameKey == null) continue
      if (bill.accountId !== null && c.accountId !== bill.accountId) continue
      if (names.has(c.nameKey) || taken.has(c.nameKey)) continue
      if (
        c.seriesKey !== null &&
        (linked.has(c.seriesKey) || bill.otherSeries?.includes(c.seriesKey))
      )
        continue
      found.set(c.nameKey, [...(found.get(c.nameKey) ?? []), c])
    }
    const fits = [...found].flatMap(([key, all]) => {
      const free = (list: readonly BillCharge[]) =>
        list
          .filter((c) => !used.has(c.id) && isNearDue(bill, c.occurredOn))
          .sort((a, b) => b.occurredOn.localeCompare(a.occurredOn))
      const same = all.filter((c) => c.amountCents === bill.amountCents)
      const near = free(same)
      const onDue = near.some((c) => c.occurredOn >= addDays(bill.firstDueOn, -GUESS_DAYS))
      if (!bill.varies && oncePerMonth(same) && (onDue || near.length >= GUESS_TIMES)) {
        return near[0] === undefined ? [] : [{ key, last: near[0] }]
      }
      // O valor muda (a luz) ou acabou de mudar (a internet subiu): aí o que diz é o
      // costume. Um por mês, perto do dia, em valor parecido, por vários meses.
      if (!oncePerMonth(all) || (!bill.varies && same.length === 0)) return []
      const usual = free(all.filter((c) => isAlike(bill, c.amountCents)))
      return usual[0] !== undefined && usual.length >= GUESS_ALIKE_TIMES
        ? [{ key, last: usual[0] }]
        : []
    })
    const [only] = fits
    if (only === undefined || fits.length > 1) continue
    asked.set(bill.id, only.last)
    taken.add(only.key)
  }
  return asked
}

/** Perto de um vencimento, inclusive dos que viriam antes do primeiro cadastrado. */
function isNearDue(bill: Bill, on: LocalDate): boolean {
  if (bill.cadence === 'monthly') {
    return daysFromDay(on, Number(bill.firstDueOn.slice(8, 10))) <= GUESS_DAYS
  }
  return billDates(bill, addDays(on, -GUESS_DAYS), addDays(on, GUESS_DAYS)).length > 0
}

/** Dias até o dia `day` mais perto, no mês da data ou nos vizinhos. */
function daysFromDay(on: LocalDate, day: number): number {
  const base = `${on.slice(0, 7)}-01`
  return Math.min(
    ...[-1, 0, 1].map((n) => {
      const month = addMonthsClamped(base, n).slice(0, 7)
      const last = Number(addDays(addMonthsClamped(`${month}-01`, 1), -1).slice(8, 10))
      const due = `${month}-${String(Math.min(day, last)).padStart(2, '0')}`
      return daysBetween(on, due)
    }),
  )
}

const daysBetween = (a: LocalDate, b: LocalDate) =>
  Math.abs(Date.parse(a) - Date.parse(b)) / 86_400_000

/**
 * A cobrança é desta conta, sem dúvida? Pela ligação que a pessoa fez (com valor
 * parecido, se é fixo) ou pelo próprio nome da conta ("Aluguel"), aí com o mesmo valor.
 */
function pays(bill: Bill, charge: BillCharge): boolean {
  const off = Math.abs(charge.amountCents - bill.amountCents)
  if (bill.seriesKey !== null && charge.seriesKey === bill.seriesKey) {
    return bill.varies || off <= bill.amountCents * LINKED_SLACK
  }
  if (charge.nameKey == null || charge.nameKey !== seriesKeyOf(bill.name)) return false
  return bill.varies || off === 0
}

export function billDues({ bills, payments, charges, today, from, to }: BillsInput): BillDue[] {
  const said = new Map(payments.map((p) => [`${p.billId}|${p.dueOn}`, p]))
  const byId = new Map(charges.map((c) => [c.id, c]))
  const used = new Set(payments.flatMap((p) => p.transactionId ?? []))
  const own = new Map(bills.map((b) => [b.id, charges.filter((c) => pays(b, c))]))
  const all = bills.flatMap((bill) =>
    billDates(bill, from, to).map((dueOn) => ({
      bill,
      dueOn,
      answer: said.get(`${bill.id}|${dueOn}`),
    })),
  )
  const found = matchCharges(
    all.filter((d) => d.answer === undefined),
    own,
    used,
  )
  const result = all.map(({ bill, dueOn, answer }): BillDue => {
    const key = `${bill.id}|${dueOn}`
    const charge =
      answer === undefined
        ? (found.get(key) ?? null)
        : answer.transactionId === null
          ? null
          : (byId.get(answer.transactionId) ?? null)
    const settled = answer?.status === 'open' ? undefined : answer?.status
    const state: BillState = settled ?? (charge !== null ? 'paid' : dueOn < today ? 'late' : 'due')
    const open = state === 'late' || state === 'due'
    return {
      bill,
      dueOn,
      state,
      amountCents:
        charge?.amountCents ?? expectedCents(bill, payments, own.get(bill.id) ?? [], byId),
      estimated: open && bill.varies,
      charge,
      marked: settled !== undefined,
    }
  })
  return result.sort(
    (a, b) => a.dueOn.localeCompare(b.dueOn) || a.bill.name.localeCompare(b.bill.name, 'pt-BR'),
  )
}

/**
 * Cada cobrança paga um vencimento só. Os pares mais certos escolhem primeiro (o
 * valor exato, depois o dia mais perto), e não a ordem em que as contas foram
 * cadastradas.
 */
function matchCharges(
  dues: readonly { bill: Bill; dueOn: LocalDate }[],
  own: ReadonlyMap<string, readonly BillCharge[]>,
  taken: ReadonlySet<string>,
): Map<string, BillCharge> {
  const pairs = dues.flatMap(({ bill, dueOn }) =>
    (own.get(bill.id) ?? [])
      .filter((c) => !taken.has(c.id) && daysBetween(c.occurredOn, dueOn) <= BILL_MATCH_DAYS)
      .map((charge) => ({
        key: `${bill.id}|${dueOn}`,
        charge,
        off: bill.varies ? 0 : Math.abs(charge.amountCents - bill.amountCents),
        gap: daysBetween(charge.occurredOn, dueOn),
      })),
  )
  pairs.sort((a, b) => a.off - b.off || a.gap - b.gap || a.charge.id.localeCompare(b.charge.id))
  const used = new Set<string>()
  const found = new Map<string, BillCharge>()
  for (const { key, charge } of pairs) {
    if (found.has(key) || used.has(charge.id)) continue
    found.set(key, charge)
    used.add(charge.id)
  }
  return found
}

/** Valor fixo é o cadastrado. O que varia usa a mediana dos últimos pagamentos. */
function expectedCents(
  bill: Bill,
  payments: readonly BillPayment[],
  own: readonly BillCharge[],
  byId: ReadonlyMap<string, BillCharge>,
): Cents {
  if (!bill.varies) return bill.amountCents
  const marked = payments.flatMap((p) => {
    const charge =
      p.billId === bill.id && p.transactionId !== null ? byId.get(p.transactionId) : null
    return charge == null ? [] : [charge]
  })
  const recent = [...new Map([...own, ...marked].map((c) => [c.id, c])).values()]
    .sort((a, b) => b.occurredOn.localeCompare(a.occurredOn))
    .slice(0, TYPICAL_PAYMENTS)
    .map((c) => c.amountCents)
    .sort((a, b) => a - b)
  return recent[Math.floor((recent.length - 1) / 2)] ?? bill.amountCents
}

/** O que ainda falta pagar até uma data: as atrasadas recentes e as que vêm. */
export function openBills(dues: readonly BillDue[], today: LocalDate): BillDue[] {
  const oldest = addDays(today, -BILL_LATE_DAYS)
  return dues.filter((d) => (d.state === 'due' || d.state === 'late') && d.dueOn >= oldest)
}
