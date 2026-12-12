/**
 * Textos das respostas, num lugar só (ADR 0009 e 0019). O app e o bot usam o
 * mesmo. Mesmas regras de voz dos vigias: frase curta, coloquial, com o
 * número e o próximo passo, sem bronca e com no máximo um emoji.
 *
 * O valor em R$ chega formatado pela UI (regra 1 do AGENTS.md): o texto
 * recebe a função `money` em vez de formatar.
 */
import { monthOf, shiftMonth, type YearMonth } from '../ledger/month.ts'
import { sumCents, type Cents } from '../money.ts'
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

/** Quantas categorias a resposta "onde mais gastei" cita. */
const TOP_LINES = 3

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

/** "dezembro" ou "dezembro de 2025" (fora do ano atual). */
function monthLabel(month: YearMonth, today: LocalDate): string {
  const name = monthName(month)
  return month.slice(0, 4) === today.slice(0, 4) ? name : `${name} de ${month.slice(0, 4)}`
}

export function renderAnswer(answer: Answer, ctx: AnswerTextContext): string {
  const { money } = ctx
  switch (answer.kind) {
    case 'spent_category': {
      const where = `Em ${monthLabel(answer.month, ctx.today)}`
      const name = ctx.categoryName(answer.categoryId)
      if (answer.spentCents === 0) return `${where}, nada gasto com ${name} ainda: ${money(0)}.`
      const sofar = answer.month === monthOf(ctx.today) ? ' até agora' : ''
      return `${where}, foram ${money(answer.spentCents)} com ${name}${sofar}. O detalhe está no painel do mês.`
    }
    case 'spent_total': {
      const sofar = answer.month === monthOf(ctx.today) ? ' até agora' : ' no total'
      return `Em ${monthLabel(answer.month, ctx.today)}, você gastou ${money(answer.spentCents)}${sofar}. O painel do mês mostra por categoria.`
    }
    case 'income_total':
      return `Em ${monthLabel(answer.month, ctx.today)}, entraram ${money(answer.incomeCents)} de receita. O painel do mês mostra por origem.`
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
      const what = answer.categoryId === null ? '' : ` com ${ctx.categoryName(answer.categoryId)}`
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
      const label = monthLabel(answer.month, ctx.today)
      if (answer.items.length === 0)
        return `Em ${label}, nenhum gasto com categoria ainda: ${money(0)}. Quando lançar, eu conto onde foi.`
      const lines = answer.items.slice(0, TOP_LINES).map((item, index) => {
        const share =
          answer.spentCents > 0 ? Math.floor((item.spentCents * 100) / answer.spentCents) : 0
        return `${String(index + 1)}. ${ctx.categoryName(item.categoryId)}: ${money(item.spentCents)} (${String(share)}%)`
      })
      return `${capitalize(label)}, onde mais foi dinheiro:\n${lines.join('\n')}\nO painel do mês mostra o resto.`
    }
    case 'category_not_found':
      return `Não achei a categoria "${answer.hint}". Com o nome igual ao de Categorias, eu acho.`
    case 'category_ambiguous': {
      const names = answer.categoryIds.map(ctx.categoryName)
      const list =
        names.length <= 1
          ? names.join('')
          : `${names.slice(0, -1).join(', ')} ou ${names.at(-1) ?? ''}`
      return `"${answer.hint}" pode ser ${list}. Com o nome inteiro da categoria, eu respondo.`
    }
    case 'future_month':
      return `${capitalize(monthLabel(answer.month, ctx.today))} ainda não chegou. Dá para perguntar de um mês que já começou.`
  }
}
