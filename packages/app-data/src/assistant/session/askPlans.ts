/**
 * O Financin sobre compras (ADR 0046): plano novo ("quero um carro"), pergunta
 * sobre um plano ("quando dá pra comprar o notebook?") e compra de agora
 * ("cabe um celular de 2400 em 10x?"). Tudo no aparelho, sem IA.
 */
import {
  answerPlanQuestion,
  isSimulatedInstallments,
  isWishOpen,
  normalizeText,
  parseBeforeBuying,
  parsePlanPhrase,
  parsePlanQuestion,
  planKindOf,
  type LocalDate,
} from '@financas/core'

import type { LedgerGateway } from '../../ledger/data/ledgerGateway.ts'
import { LEDGER_ERROR_MESSAGES } from '../../ledger/domain/errors.ts'
import type { Account, Category } from '../../ledger/domain/types.ts'
import { formatBRL } from '../../lib/format.ts'
import { cachedPlans } from '../../plans/session/usePlans.ts'
import { categoryLabel } from '../domain/categoryLabel.ts'

/** Um botão que leva a uma tela, com o que já foi dito. */
export type ChatLink = { label: string } & (
  | { to: 'plan'; planId: string }
  /** Tela do catálogo da lupa. */
  | { to: 'screen'; id: string }
  | { to: 'new_plan'; phrase: string }
  | {
      to: 'buy'
      item: string
      cents: number
      installments: number | null
      accountId: string | null
    }
)

export interface PlanReply {
  kind: 'plan'
  text: string
  links: ChatLink[]
  /** Fica como assunto da próxima frase ("e se eu guardar 500?"). */
  planId: string | null
}

/** Só continuação declarada herda o plano: "quando cai o salário?" não é sobre ele. */
const FOLLOW_UP = /^\s*e\s/i

export async function askPlans(
  gateway: LedgerGateway,
  text: string,
  {
    accounts,
    categories,
    today,
    current,
  }: {
    accounts: readonly Account[]
    categories: readonly Category[]
    today: LocalDate
    current: string | null
  },
): Promise<PlanReply | null> {
  const active = accounts.filter((a) => a.archivedAt === null)
  const wishes = await gateway.listWishes()
  const open = wishes.ok ? wishes.value.filter((w) => isWishOpen(w.status)) : []
  const buying = parseBeforeBuying(
    text,
    active.map((a) => ({ id: a.id, name: a.name })),
  )
  const words = new Set(normalizeText(text).split(' '))
  // "Cabe um celular de 2400?" não é sobre o plano do notebook, mesmo sendo do mesmo tipo.
  const buysOther =
    buying?.kind === 'purchase' &&
    buying.totalCents !== null &&
    !open.some((w) =>
      normalizeText(w.title)
        .split(' ')
        .some((word) => word.length > 3 && words.has(word)),
    )
  const matched = parsePlanQuestion(
    text,
    open.map((w) => ({ id: w.id, title: w.title, kind: planKindOf(w.title) })),
    FOLLOW_UP.test(text) ? current : null,
  )
  const asked = buysOther && !FOLLOW_UP.test(text) ? null : matched
  const planLink = (id: string): ChatLink[] => {
    const wish = open.find((w) => w.id === id)
    return wish === undefined ? [] : [{ to: 'plan', planId: id, label: `Abrir ${wish.title}` }]
  }
  if (asked?.kind === 'which') {
    return {
      kind: 'plan',
      text: 'Tem mais de um plano assim. Qual deles?',
      links: asked.planIds.flatMap(planLink),
      planId: null,
    }
  }
  if (asked !== null) {
    const plans = await cachedPlans(gateway, { accounts, categories, today })
    if (!plans.ok) {
      return { kind: 'plan', text: LEDGER_ERROR_MESSAGES[plans.error], links: [], planId: null }
    }
    const answer = answerPlanQuestion(asked.query, plans.value.input, {
      today,
      money: formatBRL,
      categoryName: categoryLabel(categories),
      planTitle: (id) => open.find((w) => w.id === id)?.title ?? 'Outro plano',
    })
    if (answer !== null) {
      return {
        kind: 'plan',
        text: answer.text,
        links: answer.planId === null ? [] : planLink(answer.planId),
        planId: answer.planId,
      }
    }
  }

  if (buying?.kind === 'purchase' && buying.totalCents !== null) {
    const { installments } = buying
    return {
      kind: 'plan',
      text: 'Fiz a conta com as suas faturas e os seus planos.',
      links: [
        {
          to: 'buy',
          label: 'Ver se cabe',
          item: buying.item,
          cents: buying.totalCents,
          installments:
            installments !== null && isSimulatedInstallments(installments) ? installments : null,
          accountId: buying.account.kind === 'one' ? buying.account.accountId : null,
        },
      ],
      planId: null,
    }
  }

  if (parsePlanPhrase(text, today) !== null || buying?.kind === 'wish') {
    return {
      kind: 'plan',
      text: 'Bora ver se dá. Faço umas perguntas rápidas e digo em que mês cabe, já com o custo de manter.',
      links: [{ to: 'new_plan', label: 'Montar o plano', phrase: text }],
      planId: null,
    }
  }
  return null
}
