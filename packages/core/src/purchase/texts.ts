/**
 * Falas da Preguiça 🦥 (ADR 0026), num lugar só: o bot e o app usam o mesmo
 * texto. Regras de voz do ADR 0009: frase curta, coloquial, sempre com o
 * número e o próximo passo, nunca bronca nem culpa, no máximo um emoji. O
 * valor chega formatado pela UI (`money`), como no catálogo dos vigias.
 */
import type { YearMonth } from '../ledger/month.ts'
import { sumCents, type Cents } from '../money.ts'
import { PERSONAS } from '../monitors/catalog.ts'
import type { LocalDate } from '../time.ts'
import type { CashOffer } from './cashOffer.ts'
import type { Simulation } from './simulate.ts'

export const PLANNER = PERSONAS.wish_check

const SHORT_MONTHS = [
  'jan',
  'fev',
  'mar',
  'abr',
  'mai',
  'jun',
  'jul',
  'ago',
  'set',
  'out',
  'nov',
  'dez',
]

/** "jan" no ano de hoje; "jan/2028" em outro ano. */
export function shortMonth(month: YearMonth, today: LocalDate): string {
  const name = SHORT_MONTHS[Number(month.slice(5, 7)) - 1] ?? month
  return month.slice(0, 4) === today.slice(0, 4) ? name : `${name}/${month.slice(0, 4)}`
}

/** "20/12". */
export const dayMonth = (date: LocalDate) => `${date.slice(8, 10)}/${date.slice(5, 7)}`

/** "1,8%" a partir de pontos-base (180). */
export function percentFromBp(bp: number): string {
  const whole = Math.trunc(bp / 100)
  const rest = Math.abs(bp % 100)
  if (rest === 0) return `${String(whole)}%`
  const decimals = rest % 10 === 0 ? String(rest / 10) : String(rest).padStart(2, '0')
  return `${String(whole)},${decimals}%`
}

export interface PlannerTextContext {
  today: LocalDate
  money: (cents: Cents) => string
  /** false = sem o emoji no fim (Financin e listas). */
  emoji?: boolean
}

function withEmoji(text: string, ctx: PlannerTextContext): string {
  return ctx.emoji === false ? text : `${text} ${PLANNER.emoji}`
}

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

export interface SimulationLabel {
  /** O que é ("celular"); vazio = "A compra". */
  item: string
  totalCents: Cents
  installments: number
  /** Nome do cartão; null = à vista na conta. */
  cardName: string | null
  /** Descrição da parcela que acaba, pelo id do grupo (a UI tem os nomes). */
  endingLabel?: (groupId: string) => string | undefined
}

/** "Celular de R$ 2.400,00 em 10x de R$ 240,00 no Inter". */
function purchaseLabel(sim: Simulation, label: SimulationLabel, ctx: PlannerTextContext): string {
  const what = label.item === '' ? 'A compra' : capitalize(label.item)
  const price = `${what} de ${ctx.money(label.totalCents)}`
  if (label.cardName === null) return `${price} à vista`
  if (label.installments === 1) return `${price} à vista no ${label.cardName}`
  return `${price} em ${String(label.installments)}x de ${ctx.money(sim.installmentCents)} no ${label.cardName}`
}

const VERDICT_WORDS = {
  fits: 'cabe com folga',
  tight: 'cabe, mas aperta',
  no_fit: 'não cabe agora',
  limit_only: 'cabe no limite',
  unknown: 'faltam dados para dizer',
} as const

/** A resposta do "Cabe no bolso?" para o bot e o Financin. */
export function renderSimulation(
  sim: Simulation,
  label: SimulationLabel,
  ctx: PlannerTextContext,
): string {
  const { money, today } = ctx
  const lines: string[] = []

  if (sim.reason === 'limit' && sim.availableLimitCents !== null) {
    const free = sim.availableLimitCents < 0 ? 0 : sim.availableLimitCents
    lines.push(
      `${purchaseLabel(sim, label, ctx)}: o limite livre é ${money(free)}, e a compra prende o valor todo de uma vez. Não cabe agora.`,
      'Dá pra tentar outro cartão ou esperar uma fatura ser paga e liberar limite.',
    )
    return withEmoji(lines.join('\n'), ctx)
  }

  lines.push(`${purchaseLabel(sim, label, ctx)}: ${VERDICT_WORDS[sim.verdict]}.`)

  if (label.cardName !== null && sim.months.length > 0) {
    const shown = sim.months.slice(0, 4)
    const row = shown
      .map(
        (m) => `${shortMonth(m.month, today)} ${money(sumCents([m.billCents, m.purchaseCents]))}`,
      )
      .join(' · ')
    const more = sim.months.length > shown.length ? ' …' : ''
    lines.push(`Faturas com a compra: ${row}${more}`)
  }

  if (sim.minSlackCents !== null && sim.tightestMonth !== null) {
    const when = shortMonth(sim.tightestMonth, today)
    if (sim.minSlackCents < 0) {
      lines.push(
        `Em ${when} faltariam ${money(-sim.minSlackCents)}, ${sim.months[0]?.parts?.basis === 'month' ? 'pela previsão do mês' : 'pela média de receitas e gastos'}.`,
      )
    } else if (sim.months.length === 1 && label.cardName === null) {
      lines.push(
        `${sim.months[0]?.parts?.basis === 'month' ? 'Pela previsão do mês, ele' : 'Pela média, o mês'} fecha com uns ${money(sim.minSlackCents)} de folga depois da compra.`,
      )
    } else {
      lines.push(
        `O mês mais apertado é ${when}, com ${money(sim.minSlackCents)} de folga pela média.`,
      )
    }
  }

  const [ending] = sim.endings
  if (ending !== undefined && sim.verdict !== 'fits') {
    const name = label.endingLabel?.(ending.groupId) ?? (ending.description || 'Uma parcela')
    lines.push(
      `${capitalize(name)} acaba em ${shortMonth(ending.lastMonth, today)} e libera ${money(ending.monthlyCents)} por mês.`,
    )
  }

  if (sim.wait !== null) {
    const plural = sim.wait.months === 1 ? 'mês' : 'meses'
    lines.push(
      `Se esperar ${String(sim.wait.months)} ${plural}, cabe com ${money(sim.wait.minSlackCents)} de folga no mês mais apertado.`,
    )
  } else if (sim.verdict === 'no_fit') {
    lines.push('Dá pra guardar na geladeira, e eu volto a perguntar mais pra frente.')
  }

  if (sim.verdict === 'limit_only' || sim.verdict === 'unknown') {
    lines.push(
      sim.historyMonths === 0
        ? 'Ainda não tenho meses fechados de histórico, então olhei só o limite e as faturas.'
        : `Sem receita lançada nos últimos ${String(sim.historyMonths)} meses, olhei só o limite e as faturas.`,
    )
  }
  return withEmoji(lines.join('\n'), ctx)
}

/** À vista com desconto × parcelado. */
export function renderCashOffer(
  offer: CashOffer,
  input: { cashCents: Cents; installmentTotalCents: Cents; installments: number },
  cashSimulation: Simulation | null,
  ctx: PlannerTextContext,
): string {
  const { money } = ctx
  const parcel = Math.floor(input.installmentTotalCents / input.installments)
  if (input.cashCents > input.installmentTotalCents) {
    return withEmoji(
      `À vista ${money(input.cashCents)} sai ${money(sumCents([input.cashCents, -input.installmentTotalCents]))} mais caro que ${String(input.installments)}x de ${money(parcel)} (${money(input.installmentTotalCents)} no total). Parcelado sem juros ganha.`,
      ctx,
    )
  }
  if (offer.savingCents === 0) {
    return withEmoji(
      `Sem desconto à vista, ${String(input.installments)}x de ${money(parcel)} dá os mesmos ${money(input.installmentTotalCents)}: parcelar sem juros deixa o dinheiro na conta por mais tempo.`,
      ctx,
    )
  }
  const head = `À vista ${money(input.cashCents)} ou ${String(input.installments)}x de ${money(parcel)} (${money(input.installmentTotalCents)} no total): à vista sai ${money(offer.savingCents)} mais barato, ${percentFromBp(offer.savingBp)} de desconto.`
  const rate = `É como se o parcelado cobrasse ${percentFromBp(offer.monthlyRateBp)} ao mês.`
  const cashSlack = cashSimulation?.minSlackCents ?? null
  if (cashSlack === null) {
    return withEmoji(`${head} ${rate}`, ctx)
  }
  if (cashSlack >= 0) {
    return withEmoji(
      `${head} ${rate} Pela média, o mês ainda fecha com ${money(cashSlack)}: vai de à vista.`,
      ctx,
    )
  }
  return withEmoji(
    `${head} Mas à vista deixaria o mês ${money(-cashSlack)} no vermelho, pela média. Parcelado pesa menos no mês.`,
    ctx,
  )
}

/** O que falta na frase do simulador. */
export const PURCHASE_HINTS = {
  noPrice: 'Faltou o preço. Tenta assim: posso comprar um celular de 2400 em 10x no inter?',
  tooManyInstallments: 'Simulo até 48x. Manda com menos parcelas.',
  noCard:
    'Você ainda não tem cartão cadastrado. Cadastre em Contas, no app, e eu passo a olhar as faturas.',
  wishNoPrice: 'Pra guardar, preciso do preço. Tenta assim: quero um fone de 300',
  tooSmall: 'Com esse preço, a parcela fica abaixo de 1 centavo. Confere o valor e as parcelas?',
} as const

export function whichCardText(cardNames: readonly string[]): string {
  const list =
    cardNames.length <= 1
      ? cardNames.join('')
      : `${cardNames.slice(0, -1).join(', ')} ou ${cardNames.at(-1) ?? ''}`
  return `Em qual cartão? Manda a frase com o nome: ${list}.`
}

export function notACardText(accountName: string, cardNames: readonly string[]): string {
  return `${accountName} é conta, não cartão. ${whichCardText(cardNames)}`
}

// -----------------------------------------------------------------------------
// Geladeira
// -----------------------------------------------------------------------------

export function wishSavedText(
  title: string,
  amountCents: Cents,
  remindOn: LocalDate,
  ctx: PlannerTextContext,
): string {
  return withEmoji(
    `Guardei ${title} de ${ctx.money(amountCents)} na geladeira. Sem pressa: volto a perguntar no dia ${dayMonth(remindOn)}.`,
    ctx,
  )
}

export function wishUndoneText(title: string): string {
  return `Tirei ${title} da geladeira. Nada guardado.`
}

export function wishGaveUpText(
  amountCents: Cents,
  yearTotalCents: Cents,
  ctx: PlannerTextContext,
): string {
  return withEmoji(
    `Desejo esfriou: ${ctx.money(amountCents)} ficam com você. Este ano já são ${ctx.money(yearTotalCents)}.`,
    ctx,
  )
}

export function wishBoughtText(title: string, ctx: PlannerTextContext): string {
  return withEmoji(
    `${capitalize(title)} comprado, aproveite! Se ainda não lançou, manda o gasto aqui com o valor e a conta, que eu lanço.`,
    ctx,
  )
}

export function wishStillWantText(
  title: string,
  amountCents: Cents,
  ctx: PlannerTextContext,
): string {
  return `${capitalize(title)} (${ctx.money(amountCents)}): ainda quer. Fiz a conta:`
}

export const WISH_ALREADY_DECIDED =
  'Esse desejo já foi resolvido. Manda /geladeira para ver os outros.'

export interface WishLine {
  title: string
  amountCents: Cents
  remindOn: LocalDate
  /** Sem status = esperando. */
  status?: 'waiting' | 'still_want'
}

function wishLineState(w: WishLine, today: LocalDate): string {
  if (w.status === 'still_want') return 'você ainda quer'
  return w.remindOn > today ? `pergunto em ${dayMonth(w.remindOn)}` : 'esperando resposta'
}

export function wishListText(
  waiting: readonly WishLine[],
  yearGaveUpCents: Cents,
  ctx: PlannerTextContext,
): string {
  const score = `Este ano você deixou de gastar ${ctx.money(yearGaveUpCents)}.`
  if (waiting.length === 0) {
    return `Geladeira vazia: ${ctx.money(0)} em desejos. Quando bater vontade, manda: quero um fone de 300\n${score}`
  }
  const total = sumCents(waiting.map((w) => w.amountCents))
  const count = waiting.length === 1 ? '1 desejo' : `${String(waiting.length)} desejos`
  const lines = waiting
    .slice(0, 10)
    .map(
      (w, i) =>
        `${String(i + 1)}. ${w.title} · ${ctx.money(w.amountCents)} · ${wishLineState(w, ctx.today)}`,
    )
  const more = waiting.length > 10 ? [`…e mais ${String(waiting.length - 10)} no app`] : []
  return [`Na geladeira (${count}, ${ctx.money(total)}):`, ...lines, ...more, score].join('\n')
}
