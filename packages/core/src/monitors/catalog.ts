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
        const percent = Math.floor((payload.spentCents * 100) / payload.plannedCents)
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
        payload.overBudget.length > 0
          ? 'Vale rever os tetos no Orçamento antes do mês correr.'
          : 'Dá pra olhar o mês com calma e ajustar os tetos do próximo.',
      )
      return {
        persona,
        title: `${capitalize(monthName(payload.month))} fechou`,
        body: `${parts.join(' ')} ${persona.emoji}`,
        action: { kind: 'month', month: payload.month },
      }
    }

    case 'wish_check': {
      const persona = PERSONAS.wish_check
      const label = ctx.wishLabel?.(payload.wishId) ?? 'Um desejo'
      return {
        persona,
        title: 'Ainda quer?',
        body: `${capitalize(label)} de ${money(payload.amountCents)} está esperando na geladeira. Dá pra dizer que ainda quer, que desistiu ou que já comprou. ${persona.emoji}`,
        action: { kind: 'wish', id: payload.wishId },
      }
    }
  }
}
