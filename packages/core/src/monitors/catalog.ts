/**
 * Catálogo único dos personagens e das falas dos vigias (ADR 0009). Um
 * arquivo só, fácil de revisar; o app e o bot (fatia 7) usam o mesmo.
 *
 * Regras de voz, para todos: frase curta, português coloquial, sempre com o
 * número e o próximo passo, humor leve, nunca bronca nem culpa, no máximo um
 * emoji por aviso (título e texto juntos). O teste do catálogo confere.
 *
 * O valor em R$ chega formatado pela UI (regra 1 do AGENTS.md): o catálogo
 * recebe a função `money` em vez de formatar.
 */
import { sumCents, type Cents } from '../money.ts'
import { progressPercent } from '../shares.ts'
import { shiftMonth, type YearMonth } from '../ledger/month.ts'
import type { LocalDate } from '../time.ts'
import type { AlertPayload, CategoryDelta } from './payload.ts'
import type { MonitorKey } from './types.ts'

export interface Persona {
  /** Valor da coluna persona (alert_rules e alerts). */
  key: string
  name: string
  emoji: string
  /** O que ele vigia, numa linha, para a tela de Ajustes. */
  watches: string
}

export const PERSONAS: Record<MonitorKey, Persona> = {
  duplicate_charge: {
    key: 'coruja',
    name: 'Coruja',
    emoji: '🦉',
    watches: 'Cobrança repetida: mesmo valor e mesma descrição em poucos dias.',
  },
  unusual_spend: {
    key: 'onca',
    name: 'Onça',
    emoji: '🐆',
    watches: 'Gasto bem acima do seu normal numa categoria.',
  },
  budget_threshold: {
    key: 'jabuti',
    name: 'Jabuti',
    emoji: '🐢',
    watches: 'Teto do orçamento chegando a 80% e passando de 100%.',
  },
  trends: {
    key: 'arara',
    name: 'Arara',
    emoji: '🦜',
    watches: 'No dia 16, as categorias que aceleraram na primeira quinzena.',
  },
  monthly_close: {
    key: 'pirarucu',
    name: 'Pirarucu',
    emoji: '🐟',
    watches: 'No começo do mês, o fechamento do mês anterior e a média para o próximo.',
  },
  wish_check: {
    key: 'preguica',
    name: 'Preguiça',
    emoji: '🦥',
    watches: 'Geladeira de desejos: depois de 7 dias, pergunta se você ainda quer.',
  },
  recurring_change: {
    key: 'boto',
    name: 'Boto',
    emoji: '🐬',
    watches: 'Contas que voltam: aumento de preço e assinatura nova.',
  },
  annual_bill: {
    key: 'formiga',
    name: 'Formiga',
    emoji: '🐜',
    watches: 'Contas do ano: avisa 30 dias antes, com o valor do ano passado.',
  },
  fee_spotted: {
    key: 'morcego',
    name: 'Morcego',
    emoji: '🦇',
    watches: 'Juros, multa, tarifa e anuidade, assim que aparecem.',
  },
  // Quem combinou o foco no fechamento é quem acompanha (ADR 0028).
  month_focus: {
    key: 'pirarucu',
    name: 'Pirarucu',
    emoji: '🐟',
    watches: 'Foco do mês: avisa quando chega no limite combinado e se passar.',
  },
}

const MONTH_NAMES = [
  'janeiro',
  'fevereiro',
  'março',
  'abril',
  'maio',
  'junho',
  'julho',
  'agosto',
  'setembro',
  'outubro',
  'novembro',
  'dezembro',
]

export function monthName(month: YearMonth): string {
  return MONTH_NAMES[Number(month.slice(5, 7)) - 1] ?? month
}

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

/** "2026-12-03" → "03/12". */
const dayMonth = (date: LocalDate) => `${date.slice(8, 10)}/${date.slice(5, 7)}`

/** "2027-01-03" → "3 de janeiro". */
const dayLong = (date: LocalDate) =>
  `${String(Number(date.slice(8, 10)))} de ${monthName(date.slice(0, 7))}`

/** "a", "a e b", "a, b e c". */
function joinList(items: readonly string[]): string {
  if (items.length <= 1) return items.join('')
  return `${items.slice(0, -1).join(', ')} e ${items.at(-1) ?? ''}`
}

export interface RenderContext {
  /** Centavos → "R$ 12,34" (formatação da UI). */
  money: (cents: Cents) => string
  /** Nome da categoria; a UI decide o que mostrar se ela sumiu. */
  categoryName: (id: string) => string
  /** Nome da conta, se a UI tiver. */
  accountName?: (id: string) => string | undefined
  /** Descrição do lançamento, se a UI tiver carregado. */
  transactionLabel?: (id: string) => string | undefined
  /** Nome do desejo da geladeira, se a UI tiver. */
  wishLabel?: (id: string) => string | undefined
}

/** Para onde o aviso leva. A UI traduz em rota; o bot, em botão. */
export type AlertAction =
  | { kind: 'transaction'; id: string }
  | { kind: 'budget' }
  | { kind: 'month'; month: YearMonth }
  | { kind: 'wish'; id: string }
  /** Contas que voltam (séries e contas do ano). */
  | { kind: 'recurring' }
  /** Raio-X do dinheiro perdido. */
  | { kind: 'xray' }
  /** Fechamento do mês (ADR 0028); `month` é o mês que fechou. */
  | { kind: 'closing'; month: YearMonth }

export interface RenderedAlert {
  persona: Persona
  title: string
  body: string
  action: AlertAction
}

export interface RenderOptions {
  /**
   * false = sem o emoji do personagem no fim do texto. O resumo do Telegram
   * junta vários avisos numa mensagem e continua com no máximo um emoji.
   */
  emoji?: boolean
}

export function renderAlert(
  payload: AlertPayload,
  ctx: RenderContext,
  options: RenderOptions = {},
): RenderedAlert {
  const rendered = renderWithEmoji(payload, ctx)
  const suffix = ` ${rendered.persona.emoji}`
  if (options.emoji === false && rendered.body.endsWith(suffix)) {
    return { ...rendered, body: rendered.body.slice(0, -suffix.length) }
  }
  return rendered
}

function renderWithEmoji(payload: AlertPayload, ctx: RenderContext): RenderedAlert {
  const { money, categoryName } = ctx
  const delta = (d: CategoryDelta) => sumCents([d.currentCents, -d.averageCents])

  switch (payload.type) {
    case 'duplicate_charge': {
      const persona = PERSONAS.duplicate_charge
      const [first, second] = payload.transactions
      const label =
        ctx.transactionLabel?.(second.id) ?? ctx.transactionLabel?.(first.id) ?? 'Uma cobrança'
      const account = ctx.accountName?.(payload.accountId)
      const where = account === undefined ? '' : ` na conta ${account}`
      const when =
        first.occurredOn === second.occurredOn
          ? `no dia ${dayMonth(first.occurredOn)}`
          : `em ${dayMonth(first.occurredOn)} e ${dayMonth(second.occurredOn)}`
      return {
        persona,
        title: 'Cobrança repetida?',
        body: `${label} de ${money(payload.amountCents)} apareceu duas vezes${where}, ${when}. Se foi engano, apague uma delas e fale com o banco. ${persona.emoji}`,
        action: { kind: 'transaction', id: second.id },
      }
    }

    case 'unusual_spend': {
      const persona = PERSONAS.unusual_spend
      const category = categoryName(payload.categoryId)
      return {
        persona,
        title: `Gasto fora do normal em ${category}`,
        body: `${money(payload.amountCents)} em ${category} no dia ${dayMonth(payload.occurredOn)}, e o seu normal ali é uns ${money(payload.typicalCents)} por vez. Se foi planejado, tudo certo; se não, vale conferir. ${persona.emoji}`,
        action: { kind: 'transaction', id: payload.transactionId },
      }
    }

    case 'budget_threshold': {
      const persona = PERSONAS.budget_threshold
      const category = categoryName(payload.categoryId)
      const planned = money(payload.plannedCents)
      if (payload.level === 80) {
        const percent = progressPercent(payload.spentCents, payload.plannedCents)
        const left = sumCents([payload.plannedCents, -payload.spentCents])
        return {
          persona,
          title: `${category} chegou a ${String(percent)}% do teto`,
          body: `Já foram ${money(payload.spentCents)} de ${planned} em ${category}. Faltam ${money(left)} até o fim do mês: dá pra ir com calma e acompanhar no Orçamento. ${persona.emoji}`,
          action: { kind: 'budget' },
        }
      }
      const over = sumCents([payload.spentCents, -payload.plannedCents])
      return {
        persona,
        title: `${category} passou do teto`,
        body:
          over <= 0
            ? `${category} bateu o teto de ${planned} certinho. Dá pra rever o teto no Orçamento ou segurar até o mês virar. ${persona.emoji}`
            : `${category} já está em ${money(payload.spentCents)}, ${money(over)} acima do teto de ${planned}. Dá pra rever o teto no Orçamento ou segurar até o mês virar. ${persona.emoji}`,
        action: { kind: 'budget' },
      }
    }

    case 'trends': {
      const persona = PERSONAS.trends
      const list = joinList(
        payload.items.map((i) => `${categoryName(i.categoryId)} (+${money(delta(i))})`),
      )
      const verb = payload.items.length === 1 ? 'veio' : 'vieram'
      return {
        persona,
        title: `Como foi a quinzena de ${monthName(payload.month)}`,
        body: `Do dia 1 ao ${String(payload.untilDay)}, ${list} ${verb} acima da média dos meses anteriores. Ainda dá tempo de ajustar na segunda metade. ${persona.emoji}`,
        action: { kind: 'month', month: payload.month },
      }
    }

    case 'monthly_close': {
      const persona = PERSONAS.monthly_close
      const parts = [
        `Foram ${money(payload.spentCents)} de gasto e ${money(payload.incomeCents)} de receita.`,
      ]
      if (payload.averageSpentCents !== null) {
        const diff = sumCents([payload.spentCents, -payload.averageSpentCents])
        parts.push(
          diff < 0
            ? `Ficou ${money(-diff)} abaixo da média, mandou bem.`
            : diff > 0
              ? `Foi ${money(diff)} acima da média dos meses anteriores.`
              : 'Bem na média dos meses anteriores.',
        )
      }
      if (payload.up.length > 0) {
        const list = payload.up.map((d) => `${categoryName(d.categoryId)} (+${money(delta(d))})`)
        parts.push(`Quem mais subiu: ${joinList(list)}.`)
      }
      if (payload.down.length > 0) {
        const list = payload.down.map((d) => `${categoryName(d.categoryId)} (-${money(-delta(d))})`)
        parts.push(`Quem mais caiu: ${joinList(list)}.`)
      }
      if (payload.overBudget.length > 0) {
        const list = payload.overBudget.map((b) => categoryName(b.categoryId))
        parts.push(`Passou do teto: ${joinList(list)}.`)
      }
      if (payload.nextMonthEstimateCents !== null) {
        parts.push(
          `Se seguir a média, ${monthName(shiftMonth(payload.month, 1))} vai em uns ${money(payload.nextMonthEstimateCents)} de gasto.`,
        )
      }
      parts.push(
        'Dá pra fazer o fechamento no app: três decisões, uns 5 minutos, e cada uma tem desfazer.',
      )
      return {
        persona,
        title: `${capitalize(monthName(payload.month))} fechou`,
        body: `${parts.join(' ')} ${persona.emoji}`,
        action: { kind: 'closing', month: payload.month },
      }
    }

    case 'wish_check': {
      const persona = PERSONAS.wish_check
      const label = ctx.wishLabel?.(payload.wishId) ?? 'Um desejo'
      return {
        persona,
        title: 'Ainda quer?',
        body: `${capitalize(label)} de ${money(payload.amountCents)} está esperando a sua decisão. Dá pra dizer que ainda quer, que desistiu ou que já comprou. ${persona.emoji}`,
        action: { kind: 'wish', id: payload.wishId },
      }
    }

    case 'recurring_change': {
      const persona = PERSONAS.recurring_change
      const label =
        ctx.transactionLabel?.(payload.transactionId) ??
        ctx.transactionLabel?.(payload.previousTransactionId)
      if (payload.change === 'price') {
        const diff = sumCents([payload.amountCents, -payload.previousAmountCents])
        return {
          persona,
          title: 'Assinatura mais cara',
          body: `${capitalize(label ?? 'Uma conta que se repete')} subiu de ${money(payload.previousAmountCents)} para ${money(payload.amountCents)} por mês, ${money(diff * 12)} a mais no ano. Se não compensa mais, dá pra trocar de plano ou cancelar. ${persona.emoji}`,
          action: { kind: 'recurring' },
        }
      }
      return {
        persona,
        title: 'Assinatura nova?',
        body: `${capitalize(label ?? 'Uma cobrança')} cobrou ${money(payload.amountCents)} pela segunda vez, um mês depois da primeira. Se foi teste grátis, cancele antes de ${dayLong(payload.nextOn)}; se fica, marque como conta fixa no app. ${persona.emoji}`,
        action: { kind: 'recurring' },
      }
    }

    case 'annual_bill': {
      const persona = PERSONAS.annual_bill
      const label =
        payload.transactionId === null ? undefined : ctx.transactionLabel?.(payload.transactionId)
      return {
        persona,
        title: 'Conta do ano chegando',
        body: `Da última vez, ${label ?? 'uma conta do ano'} veio em ${monthName(payload.lastOn.slice(0, 7))}: ${money(payload.amountCents)}. Deve vir lá por ${dayLong(payload.dueOn)}, então já dá pra separar esse valor. ${persona.emoji}`,
        action: { kind: 'recurring' },
      }
    }

    case 'fee_spotted': {
      const persona = PERSONAS.fee_spotted
      const amount = money(payload.amountCents)
      const day = dayMonth(payload.occurredOn)
      const body = {
        fee: `Tarifa de ${amount} no dia ${day}. Dá pra pedir estorno no app do banco ou trocar para um pacote mais barato.`,
        annual_fee: `Anuidade de ${amount} no dia ${day}. Vale pedir isenção no app do banco: tem cartão que tira a anuidade com um pedido ou com gasto mínimo.`,
        fine: `Multa de ${amount} no dia ${day}. Vale pedir estorno pelo app do banco, principalmente se foi a primeira vez.`,
        interest: `Juros de ${amount} no dia ${day}. Se foi rotativo, pagar a fatura inteira até o vencimento evita juros novos.`,
        charges: `Encargos de ${amount} no dia ${day}. Se foi rotativo ou cheque especial, cobrir o saldo até o vencimento evita encargos novos.`,
      }[payload.kind]
      return {
        persona,
        title: 'Dinheiro que escapou',
        body: `${body} ${persona.emoji}`,
        action: { kind: 'xray' },
      }
    }

    case 'month_focus': {
      const persona = PERSONAS.month_focus
      const category = categoryName(payload.categoryId)
      const month = monthName(payload.month)
      const total = money(payload.spentCents)
      // O foco do mês M é combinado no fechamento de M - 1.
      const action = { kind: 'closing' as const, month: shiftMonth(payload.month, -1) }
      if (payload.stage === 'at') {
        const reached =
          payload.maxCount === 1
            ? `${category} chegou ao limite de 1 vez em ${month}`
            : `${category} chegou a ${String(payload.count)} de ${String(payload.maxCount)} vezes em ${month}`
        const left =
          payload.daysLeft === 0
            ? 'Hoje é o último dia do mês: é só não gastar mais nisso hoje.'
            : `${payload.daysLeft === 1 ? 'Falta 1 dia' : `Faltam ${String(payload.daysLeft)} dias`} para o mês virar: dá pra segurar até lá ou rever o foco no app.`
        return {
          persona,
          title: 'Foco do mês no limite',
          body: `${reached}, ${total} no total. ${left} ${persona.emoji}`,
          action,
        }
      }
      const extra = payload.count - payload.maxCount
      const agreed =
        payload.maxCount === 1 ? 'a 1 combinada' : `as ${String(payload.maxCount)} combinadas`
      return {
        persona,
        title: 'Foco do mês passou',
        // O fechamento de M (feito no começo de M + 1) é o que conta como foi.
        body: `${category} foi a ${String(payload.count)} vezes em ${month}, ${extra === 1 ? 'uma' : String(extra)} a mais que ${agreed} (${total} no total). O fechamento de ${month} conta como foi; até lá, dá pra segurar ou ajustar o foco no app. ${persona.emoji}`,
        action,
      }
    }
  }
}
