/**
 * Textos das respostas, num lugar só (ADR 0009 e 0019). O app e o bot usam o
 * mesmo. Mesmas regras de voz dos vigias: frase curta, coloquial, com o
 * número e o próximo passo, sem bronca e com no máximo um emoji.
 *
 * O valor em R$ chega formatado pela UI (regra 1 do AGENTS.md): o texto
 * recebe a função `money` em vez de formatar.
 */
import { billsRightAfter, freeChoices } from '../daily/freeMoney.ts'
import { monthOf, shiftMonth, type YearMonth } from '../ledger/month.ts'
import { sumCents, type Cents } from '../money.ts'
import { sharesOf } from '../shares.ts'
import type { LocalDate } from '../time.ts'
import { monthName } from '../monitors/catalog.ts'
import type { Answer } from './answer.ts'

export interface AnswerTextContext {
  today: LocalDate
  money: (cents: Cents) => string
  /** Nome da categoria pelo id. */
  categoryName: (id: string) => string
}

/** Quantos tetos a resposta de orçamento cita. */
const BUDGET_LINES = 3

/** Quantas contas "o que vem aí" cita. */
const UPCOMING_LINES = 6

/** Quantas categorias a resposta "onde mais gastei" cita. */
const TOP_LINES = 3

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

/** Teto da descrição numa linha de lançamento. */
const DESCRIPTION_LINE_MAX = 40

/** "05/12" a partir de "2026-12-05". */
const dayMonth = (date: LocalDate) => `${date.slice(8, 10)}/${date.slice(5, 7)}`

const clip = (text: string) =>
  text.length <= DESCRIPTION_LINE_MAX ? text : `${text.slice(0, DESCRIPTION_LINE_MAX - 1).trim()}…`

/** "A, B ou C". */
function orList(names: readonly string[]): string {
  if (names.length <= 1) return names.join('')
  return `${names.slice(0, -1).join(', ')} ou ${names.at(-1) ?? ''}`
}

const plural = (count: number, one: string, many: string) =>
  `${String(count)} ${count === 1 ? one : many}`

/** "dezembro" ou "dezembro de 2025" (fora do ano atual). */
function monthLabel(month: YearMonth, today: LocalDate): string {
  const name = monthName(month)
  return month.slice(0, 4) === today.slice(0, 4) ? name : `${name} de ${month.slice(0, 4)}`
}

/** ", 8% abaixo de novembro no mesmo ponto"; vazio sem base para comparar. */
function samePoint(
  answer: { month: YearMonth; spentCents: Cents; previousToDateCents?: Cents },
  today: LocalDate,
): string {
  const previous = answer.previousToDateCents
  if (previous === undefined || previous <= 0) return ''
  const name = monthLabel(shiftMonth(answer.month, -1), today)
  const percent = Math.round(((answer.spentCents - previous) * 100) / previous)
  if (percent === 0) return `, igual a ${name} no mesmo ponto`
  return `, ${String(Math.abs(percent))}% ${percent > 0 ? 'acima' : 'abaixo'} de ${name} no mesmo ponto`
}

/** "Hoje" ou "Em dezembro": como a frase abre. */
const whereOf = (answer: { month: YearMonth; when?: string }, today: LocalDate) =>
  answer.when ?? `Em ${monthLabel(answer.month, today)}`

export function renderAnswer(answer: Answer, ctx: AnswerTextContext): string {
  const { money } = ctx
  switch (answer.kind) {
    case 'spent_category': {
      const where = whereOf(answer, ctx.today)
      const name = ctx.categoryName(answer.categoryId)
      if (answer.spentCents === 0) return `${where}, nada gasto com ${name} ainda: ${money(0)}.`
      const sofar =
        answer.when === undefined && answer.month === monthOf(ctx.today) ? ' até agora' : ''
      const pace = samePoint(answer, ctx.today)
      return `${where}, foram ${money(answer.spentCents)} com ${name}${sofar}${pace}.${answer.when === undefined ? ' O detalhe está no painel do mês.' : ''}`
    }
    case 'spent_total': {
      if (answer.when !== undefined) {
        return answer.spentCents === 0
          ? `${answer.when}, nenhum gasto lançado: ${money(0)}.`
          : `${answer.when}, você gastou ${money(answer.spentCents)}.`
      }
      const sofar = answer.month === monthOf(ctx.today) ? ' até agora' : ' no total'
      const pace = samePoint(answer, ctx.today)
      return `Em ${monthLabel(answer.month, ctx.today)}, você gastou ${money(answer.spentCents)}${sofar}${pace}. O painel do mês mostra por categoria.`
    }
    case 'spent_subject': {
      const where = whereOf(answer, ctx.today)
      if (answer.count === 0) return `${where}, nada gasto com ${answer.label} ainda: ${money(0)}.`
      const main =
        answer.topCategoryId === null
          ? ''
          : ` A maior parte em ${ctx.categoryName(answer.topCategoryId)}.`
      return `${where}, foram ${money(answer.spentCents)} com ${answer.label} (${plural(answer.count, 'lançamento', 'lançamentos')}).${main}`
    }
    case 'income_total':
      return `${whereOf(answer, ctx.today)}, entraram ${money(answer.incomeCents)} de receita.${answer.when === undefined ? ' O painel do mês mostra por origem.' : ''}`
    case 'balance':
      return `Somando ${String(answer.accounts)} ${answer.accounts === 1 ? 'conta' : 'contas'}, o saldo é ${money(answer.totalCents)}. Cartão entra negativo, com o que está em aberto.`
    case 'budget_status': {
      const label = monthLabel(answer.month, ctx.today)
      if (answer.items.length === 0) {
        return answer.categoryId === null
          ? `Nenhum teto definido para ${label}: ${money(0)} planejado. Dá para criar um em Orçamento.`
          : `${ctx.categoryName(answer.categoryId)} não tem teto em ${label}: ${money(0)} planejado. Dá para criar um em Orçamento.`
      }
      const lines = answer.items.slice(0, BUDGET_LINES).map((b) => {
        const rest =
          b.leftCents >= 0 ? `faltam ${money(b.leftCents)}` : `passou ${money(-b.leftCents)}`
        return `${ctx.categoryName(b.categoryId)}: ${String(b.percent)}% do teto (${rest})`
      })
      const more = answer.items.length - BUDGET_LINES
      const tail = more > 0 ? `\nE mais ${String(more)} em Orçamento.` : ''
      return `${capitalize(label)}, como estão os tetos:\n${lines.join('\n')}${tail}`
    }
    case 'compare_last_month': {
      const now = monthLabel(answer.month, ctx.today)
      const before = monthLabel(shiftMonth(answer.month, -1), ctx.today)
      const what =
        answer.categoryId !== null
          ? ` com ${ctx.categoryName(answer.categoryId)}`
          : answer.label !== null
            ? ` com ${answer.label}`
            : ''
      const diff = sumCents([answer.currentCents, -answer.previousCents])
      const verdict =
        diff > 0
          ? `São ${money(diff)} a mais.`
          : diff < 0
            ? `São ${money(-diff)} a menos, mandou bem.`
            : 'Igualzinho.'
      return `Em ${now}, ${money(answer.currentCents)}${what}; em ${before}, ${money(answer.previousCents)}. ${verdict}`
    }
    case 'top_categories': {
      const where = whereOf(answer, ctx.today)
      if (answer.items.length === 0)
        return `${where}, nenhum gasto com categoria ainda: ${money(0)}. Quando lançar, eu conto onde foi.`
      const listed = answer.items.map((item) => item.spentCents)
      const shares = sharesOf([...listed, answer.spentCents - sumCents(listed)], answer.spentCents)
      const lines = answer.items.slice(0, TOP_LINES).map((item, index) => {
        return `${String(index + 1)}. ${ctx.categoryName(item.categoryId)}: ${money(item.spentCents)} (${String(shares[index] ?? 0)}%)`
      })
      const tail = answer.when === undefined ? '\nO painel do mês mostra o resto.' : ''
      const title = answer.when ?? capitalize(monthLabel(answer.month, ctx.today))
      return `${title}, onde mais foi dinheiro:\n${lines.join('\n')}${tail}`
    }
    case 'forecast': {
      const f = answer.forecast
      const label = monthLabel(answer.month, ctx.today)
      const outs: string[] = []
      if (f.expectedSpendingCents > 0) outs.push(`uns ${money(f.expectedSpendingCents)} de gastos`)
      if (f.cardDueCents > 0) outs.push(`${money(f.cardDueCents)} de fatura`)
      const parts: string[] = []
      if (outs.length > 0) parts.push(`ainda devem sair ${outs.join(' e ')}`)
      if (f.expectedIncomeCents > 0) parts.push(`entrar ${money(f.expectedIncomeCents)}`)
      const detail = parts.length === 0 ? '' : ` Pela média, ${parts.join(', e ')}.`
      const history =
        f.historyMonths === 0 ? ' Sem meses anteriores ainda, contei só o saldo e as faturas.' : ''
      return `Pela previsão, você fecha ${label} com ${money(f.forecastCents)} nas contas (fora o cartão).${detail}${history}`
    }
    case 'safe_to_spend': {
      const perDay = money(Math.floor(Math.max(answer.leftCents, 0) / answer.daysLeft))
      const days = plural(answer.daysLeft, 'dia', 'dias')
      if (answer.basis === 'forecast') {
        return answer.leftCents > 0
          ? `Sem tetos no mês, fui pela previsão: você fecha com ${money(answer.leftCents)} nas contas. Dá uns ${perDay} por dia nos próximos ${days}.`
          : `Pela previsão, o mês fecha em ${money(answer.leftCents)} nas contas. Vale segurar um pouco até virar o mês.`
      }
      if (answer.categoryId !== null) {
        const name = ctx.categoryName(answer.categoryId)
        return answer.leftCents >= 0
          ? `Em ${name}, ainda cabem ${money(answer.leftCents)} no teto: uns ${perDay} por dia nos próximos ${days}.`
          : `${name} já passou ${money(-answer.leftCents)} do teto. Dá para segurar até virar o mês ou ajustar em Orçamento.`
      }
      return answer.leftCents > 0
        ? `Somando os tetos, ainda cabem ${money(answer.leftCents)} em ${days}: uns ${perDay} por dia.`
        : `Os tetos do mês já foram usados: ${money(0)} sobrando. Dá para rever em Orçamento.`
    }
    case 'free_money': {
      const { free } = answer
      const until = dayMonth(free.until)
      if (free.shortOn !== null) {
        return `Hoje, melhor segurar: pelo que já está marcado, o saldo fica negativo em ${dayMonth(free.shortOn)}, faltando ${money(-free.lowest.cents)}.`
      }
      if (free.freeCents <= 0) {
        return `O que há na conta já tem destino: ${money(0)} livres até ${until}.`
      }
      const income =
        free.nextIncome === null ? '' : `, véspera da próxima entrada (${free.nextIncome.label})`
      const choices = freeChoices(free)
      const keeping = choices.find((c) => c.kind === 'keeping')
      const other = choices.find((c) => c.kind !== 'keeping')
      const bills = billsRightAfter(free)
      const when = bills[0] === undefined ? '' : `, que vence em ${dayMonth(bills[0].on)}`
      const owed = money(-sumCents(bills.map((b) => b.amountCents)))
      const which = bills.length > 1 ? `as faturas (${owed})` : `a fatura de ${owed}${when}`
      const lines = [
        ...(keeping === undefined
          ? []
          : [
              keeping.freeCents <= 0
                ? `Guardando ${which}, não sobra nada por dia: faltam ${money(-keeping.freeCents)}.`
                : `Guardando ${which}, dá para gastar ${money(keeping.perDayCents)} por dia até ${until}${income}.`,
            ]),
        ...(other === undefined
          ? []
          : [
              other.kind === 'plain'
                ? `Dá para gastar ${money(other.perDayCents)} por dia até ${until}${income}. São ${money(other.freeCents)} livres, já descontadas as contas que vêm aí.`
                : `Deixando ${bills.length > 1 ? 'as faturas' : 'a fatura'} para a próxima entrada, ${money(other.perDayCents)} por dia${keeping === undefined ? ` até ${until}` : ''}.`,
            ]),
      ]
      return lines.join('\n')
    }
    case 'upcoming': {
      if (answer.items.length === 0)
        return `Nada marcado para os próximos 30 dias: ${money(0)} a pagar. Conta que se repete aparece aqui a partir do terceiro mês.`
      const outs = answer.items.filter((i) => i.amountCents < 0)
      const ins = answer.items.filter((i) => i.amountCents > 0)
      const lines = answer.items
        .slice(0, UPCOMING_LINES)
        .map(
          (i) =>
            `${dayMonth(i.on)} · ${clip(i.source === 'statement' ? `Fatura ${i.label}` : i.label)} · ${i.amountCents > 0 ? '+' : ''}${money(Math.abs(i.amountCents))}`,
        )
      const more = answer.items.length - UPCOMING_LINES
      const tail = more > 0 ? `\nE mais ${String(more)} no Início.` : ''
      const totals = [
        ...(outs.length > 0 ? [`saem ${money(-sumCents(outs.map((i) => i.amountCents)))}`] : []),
        ...(ins.length > 0 ? [`entram ${money(sumCents(ins.map((i) => i.amountCents)))}`] : []),
      ].join(' e ')
      return `Nos próximos 30 dias ${totals}:\n${lines.join('\n')}${tail}`
    }
    case 'transactions': {
      const where = whereOf(answer, ctx.today)
      const inside = `${where.charAt(0).toLowerCase()}${where.slice(1)}`
      const about = answer.label === null ? '' : ` com ${answer.label}`
      if (answer.count === 0) return `${where}, nenhum gasto${about} ainda: ${money(0)}.`
      const title =
        answer.mode === 'biggest'
          ? `Os maiores gastos${about} ${inside}:`
          : `Gastos${about} ${inside}, do mais recente:`
      const lines = answer.items.map(
        (t) =>
          `${dayMonth(t.occurredOn)} · ${clip(t.description === '' ? 'sem descrição' : t.description)} · ${money(t.spentCents)}`,
      )
      const tail =
        answer.count > answer.items.length
          ? `São ${plural(answer.count, 'gasto', 'gastos')}, somando ${money(answer.spentCents)}. O resto está em Lançamentos.`
          : `Total: ${money(answer.spentCents)}.`
      return `${title}\n${lines.join('\n')}\n${tail}`
    }
    case 'clarify':
      return `"${answer.hint}" pode ser ${orList(answer.options.map((o) => o.label))}. Qual delas?`
    case 'category_not_found': {
      const base = `Não achei "${answer.hint}" nos lançamentos do mês.`
      if (answer.suggestions.length === 0)
        return `${base} Tente com o nome de uma categoria, do jeito que está em Categorias.`
      return `${base} Onde mais foi dinheiro: ${orList(answer.suggestions.map((o) => o.label))}. É algum deles?`
    }
    case 'no_budget_for_subject':
      return `Teto só existe por categoria, e ${answer.label} não é uma. Pergunte quanto gastou com ${answer.label} que eu respondo.`
    case 'forecast_not_current':
      return `A previsão é só do mês que está correndo. De ${monthLabel(answer.month, ctx.today)}, dá para perguntar quanto gastou.`
    case 'needs_app':
      return 'Essa eu mostro no app, no painel do mês.'
    case 'future_month':
      return `${capitalize(monthLabel(answer.month, ctx.today))} ainda não chegou. Dá para perguntar de um mês que já começou.`
  }
}
