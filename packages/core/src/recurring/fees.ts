/**
 * Raio-X do dinheiro perdido (ADR 0027): o que se pagou sem levar nada em
 * troca. Juros, multa, IOF, tarifa, anuidade e encargos, reconhecidos por
 * regras na descrição (sem IA), somados no ano e no mês.
 *
 * O plano de saída ("avalanche": a dívida de juros mais altos primeiro) roda
 * sobre o saldo e a taxa que a pessoa digita: o app não conhece a taxa.
 * Tudo em centavos inteiros (regra 1).
 */
import { normalizeText } from '../import/normalize.ts'
import { sumCents, type Cents } from '../money.ts'
import type { LocalDate } from '../time.ts'

export const FEE_KINDS = ['interest', 'fine', 'iof', 'fee', 'annual_fee', 'charges'] as const
export type FeeKind = (typeof FEE_KINDS)[number]

/**
 * A palavra precisa abrir a descrição (depois de um prefixo do banco, como
 * "deb" ou "cobranca"): "Padaria Tarifa Zero" e "Mercado Multa" são lojas.
 * Estorno é dinheiro que volta, não perdido.
 */
const LEADING_NOISE = new Set(['deb', 'debito', 'cobranca', 'cob', 'lanc', 'pgto', 'pag'])
const RULES: readonly { kind: FeeKind; starts: readonly string[] }[] = [
  { kind: 'iof', starts: ['iof'] },
  { kind: 'interest', starts: ['juros', 'jur', 'juro'] },
  { kind: 'fine', starts: ['multa'] },
  { kind: 'annual_fee', starts: ['anuidade', 'anuid'] },
  { kind: 'charges', starts: ['encargos', 'encargo', 'enc'] },
  { kind: 'fee', starts: ['tarifa', 'tar'] },
]

/**
 * Palavras comuns demais para valer sozinhas ("Cesta básica", "Taxa de
 * entrega", "Pacote de viagem"): só são tarifa com a palavra seguinte do banco.
 */
const BANK_FEE_PAIRS: ReadonlyMap<string, readonly string[]> = new Map([
  [
    'taxa',
    [
      'manutencao',
      'mensal',
      'adm',
      'administracao',
      'saque',
      'ted',
      'doc',
      'pix',
      'extrato',
      'emissao',
      'conta',
      'cartao',
    ],
  ],
  ['cesta', ['servicos', 'serv', 'srv', 'tarifas', 'relacionamento']],
  ['pacote', ['servicos', 'serv', 'srv', 'tarifas']],
])

const REFUND_WORDS = new Set(['estorno', 'devolucao'])
const REFUND_NOISE = new Set(['de', 'do', 'da', 'cred', 'credito'])

function kindOfWords(words: readonly string[]): FeeKind | null {
  let i = 0
  while (i < words.length && LEADING_NOISE.has(words[i] ?? '')) i++
  const first = words[i]
  if (first === undefined) return null
  const pair = BANK_FEE_PAIRS.get(first)
  if (pair !== undefined) return pair.includes(words[i + 1] ?? '') ? 'fee' : null
  return RULES.find((r) => r.starts.includes(first))?.kind ?? null
}

function wordsOf(description: string): string[] {
  return normalizeText(description)
    .split(' ')
    .filter((w) => w !== '')
}

export function feeKind(description: string): FeeKind | null {
  const words = wordsOf(description)
  if (words.some((w) => REFUND_WORDS.has(w))) return null
  return kindOfWords(words)
}

/** "Estorno de tarifa", "Devolução anuidade": o tipo que voltou, ou null. */
export function feeRefundKind(description: string): FeeKind | null {
  const words = wordsOf(description)
  if (!words.some((w) => REFUND_WORDS.has(w))) return null
  return kindOfWords(words.filter((w) => !REFUND_WORDS.has(w) && !REFUND_NOISE.has(w)))
}

export interface FeeRow {
  id: string
  occurredOn: LocalDate
  /** Negativo = saída. */
  amountCents: Cents
  description: string
  transferId: string | null
}

export interface LostMoney {
  yearCents: Cents
  monthCents: Cents
  /** Do tipo que mais custou ao que menos custou, no ano. */
  byKind: { kind: FeeKind; cents: Cents; count: number }[]
  /** A maior cobrança do ano (para "vale pedir isenção"). */
  biggest: (FeeRow & { kind: FeeKind }) | null
}

/**
 * Soma o dinheiro perdido no ano ("AAAA") e no mês ("AAAA-MM"), já tirando o
 * estorno do mesmo tipo (a tarifa que o banco devolveu não foi perdida).
 */
export function lostMoney(
  rows: readonly FeeRow[],
  period: { year: string; month: string },
): LostMoney {
  const inYear = rows.filter(
    (row) => row.transferId === null && row.occurredOn.slice(0, 4) === period.year,
  )
  const found = inYear.flatMap((row) => {
    if (row.amountCents >= 0) return []
    const kind = feeKind(row.description)
    return kind === null ? [] : [{ ...row, kind }]
  })
  const refunds = inYear.flatMap((row) => {
    if (row.amountCents <= 0) return []
    const kind = feeRefundKind(row.description)
    return kind === null ? [] : [{ ...row, kind }]
  })
  /** Perdido menos devolvido, nunca abaixo de zero por tipo. */
  const net = (of: (r: { occurredOn: LocalDate }) => boolean) =>
    FEE_KINDS.map((kind) => {
      const lost = sumCents(
        found.filter((r) => r.kind === kind && of(r)).map((r) => -r.amountCents),
      )
      const back = sumCents(
        refunds.filter((r) => r.kind === kind && of(r)).map((r) => r.amountCents),
      )
      return {
        kind,
        cents: Math.max(0, lost - back),
        count: found.filter((r) => r.kind === kind && of(r)).length,
      }
    })
  const yearKinds = net(() => true)
  const byKind = yearKinds
    .filter((k) => k.count > 0 && k.cents > 0)
    .sort((a, b) => b.cents - a.cents || a.kind.localeCompare(b.kind))
  const biggest =
    [...found].sort((a, b) => a.amountCents - b.amountCents || a.id.localeCompare(b.id))[0] ?? null
  return {
    yearCents: sumCents(yearKinds.map((k) => k.cents)),
    monthCents: sumCents(net((r) => r.occurredOn.startsWith(period.month)).map((k) => k.cents)),
    byKind,
    biggest,
  }
}

export interface Debt {
  id: string
  balanceCents: Cents
  /** Juros ao mês em pontos-base (12% = 1200). */
  monthlyRateBp: number
}

export interface PayoffPlan {
  /** Ordem de pagamento: a de juros mais altos primeiro. */
  order: string[]
  /** false = o pagamento não vence os juros (a dívida não acaba). */
  feasible: boolean
  /** Em quantos meses tudo acaba; null = não acaba. */
  months: number | null
  /** Juros pagos até acabar (zero quando não acaba). */
  interestCents: Cents
  /** Juros do primeiro mês: o piso da parcela ("tente mais que isso"). */
  firstMonthInterestCents: Cents
  /** Por que não acaba: os juros ganham da parcela, ou passa de 50 anos. */
  reason: 'interest' | 'too_long' | null
}

/** Juros ao mês aceitos: até 100% (10.000 pontos-base). */
export const MAX_MONTHLY_RATE_BP = 10000

/**
 * "12,99" (ou "12.99", "12", "0,5") → 1299 pontos-base, só em inteiros.
 * null = fora do formato, zero ou acima de 100% ao mês.
 */
export function parseMonthlyRateBp(text: string): number | null {
  const match = /^(\d{1,3})(?:[,.](\d{1,2}))?$/.exec(text.trim())
  if (match === null) return null
  const whole = Number(match[1])
  const fraction = Number((match[2] ?? '').padEnd(2, '0'))
  const bp = whole * 100 + fraction
  return bp > 0 && bp <= MAX_MONTHLY_RATE_BP ? bp : null
}

/** Teto da simulação: 50 anos. */
const MAX_PAYOFF_MONTHS = 600

/** Juros de um mês, com arredondamento meio para cima, só em inteiros. */
function monthlyInterest(balance: Cents, rateBp: number): Cents {
  return Math.floor((balance * rateBp + 5000) / 10000)
}

/**
 * Plano de saída pela avalanche: todo mês os juros entram, e o pagamento vai
 * inteiro para a dívida mais cara; o que sobra passa para a próxima.
 * Simplificação dita na tela: sem compra nova e sem pagamento mínimo das outras.
 */
export function payoffPlan(
  debts: readonly Debt[],
  { monthlyPaymentCents }: { monthlyPaymentCents: Cents },
): PayoffPlan {
  const sorted = [...debts]
    .filter((d) => d.balanceCents > 0)
    .sort((a, b) => b.monthlyRateBp - a.monthlyRateBp || a.id.localeCompare(b.id))
  const order = sorted.map((d) => d.id)
  const balances = sorted.map((d) => d.balanceCents)
  const firstMonthInterestCents = sumCents(
    sorted.map((d) => monthlyInterest(d.balanceCents, d.monthlyRateBp)),
  )
  let interest = 0
  for (let month = 1; month <= MAX_PAYOFF_MONTHS; month++) {
    if (balances.every((b) => b === 0)) {
      return {
        order,
        feasible: true,
        months: month - 1,
        interestCents: interest,
        firstMonthInterestCents,
        reason: null,
      }
    }
    let monthInterest = 0
    sorted.forEach((d, i) => {
      const owed = balances[i] ?? 0
      const added = owed === 0 ? 0 : monthlyInterest(owed, d.monthlyRateBp)
      monthInterest += added
      balances[i] = owed + added
    })
    if (monthInterest >= monthlyPaymentCents) {
      return {
        order,
        feasible: false,
        months: null,
        interestCents: 0,
        firstMonthInterestCents,
        reason: 'interest',
      }
    }
    interest += monthInterest
    let left = monthlyPaymentCents
    for (let i = 0; i < balances.length && left > 0; i++) {
      const paid = Math.min(balances[i] ?? 0, left)
      balances[i] = (balances[i] ?? 0) - paid
      left -= paid
    }
  }
  return balances.every((b) => b === 0)
    ? {
        order,
        feasible: true,
        months: MAX_PAYOFF_MONTHS,
        interestCents: interest,
        firstMonthInterestCents,
        reason: null,
      }
    : {
        order,
        feasible: false,
        months: null,
        interestCents: 0,
        firstMonthInterestCents,
        reason: 'too_long',
      }
}

export interface PayoffOption {
  /** `more`: pagar mais por mês. `savings`: usar agora o que está guardado. */
  kind: 'more' | 'savings'
  /** A parcela nova, ou quanto sai do guardado. */
  cents: Cents
  months: number
  interestCents: Cents
  /** Juros a menos que no plano de partida. */
  savedCents: Cents
}

/** A parcela da comparação: metade a mais, para cima em R$ 10. */
const MORE_SHARE = 1.5
const MORE_ROUNDING_CENTS = 1000

/**
 * O mesmo plano com mais dinheiro, para comparar. Só mostra a conta: não sugere
 * crédito novo nem diz para esvaziar a reserva (ADR 0027).
 */
export function payoffOptions(
  debts: readonly Debt[],
  { monthlyPaymentCents, savingsCents }: { monthlyPaymentCents: Cents; savingsCents: Cents },
): PayoffOption[] {
  const base = payoffPlan(debts, { monthlyPaymentCents })
  if (!base.feasible) return []
  const option = (kind: PayoffOption['kind'], cents: Cents, plan: PayoffPlan): PayoffOption[] =>
    plan.months === null || plan.interestCents >= base.interestCents
      ? []
      : [
          {
            kind,
            cents,
            months: plan.months,
            interestCents: plan.interestCents,
            savedCents: base.interestCents - plan.interestCents,
          },
        ]
  const more =
    Math.ceil((monthlyPaymentCents * MORE_SHARE) / MORE_ROUNDING_CENTS) * MORE_ROUNDING_CENTS
  // O guardado abate primeiro a de juros mais altos, na mesma ordem do plano.
  let left = Math.max(0, savingsCents)
  const reduced = base.order.flatMap((id) => {
    const debt = debts.find((d) => d.id === id)
    if (debt === undefined) return []
    const paid = Math.min(left, debt.balanceCents)
    left -= paid
    return [{ ...debt, balanceCents: debt.balanceCents - paid }]
  })
  const used = Math.max(0, savingsCents) - left
  return [
    ...option('more', more, payoffPlan(debts, { monthlyPaymentCents: more })),
    ...(used === 0 ? [] : option('savings', used, payoffPlan(reduced, { monthlyPaymentCents }))),
  ]
}
