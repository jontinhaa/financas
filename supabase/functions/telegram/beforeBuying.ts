/**
 * "Antes de comprar" no bot (ADR 0026): o "Cabe no bolso?" e a geladeira de
 * desejos. Tudo é calculado no core; daqui só saem leituras do banco (por
 * p_user_id) e mensagens. Nada vai para a IA: as frases são lidas pelo parser
 * local (regra 6), e o que ele não entende segue o caminho de sempre.
 */
import {
  compareCashOffer,
  cashWithDiscount,
} from '../../../packages/core/src/purchase/cashOffer.ts'
import { purchaseHistory } from '../../../packages/core/src/purchase/history.ts'
import type {
  BeforeBuyingPhrase,
  PurchaseQuestion,
} from '../../../packages/core/src/purchase/phrase.ts'
import {
  simulatePurchase,
  type PaymentSource,
  type Simulation,
  type SimulationCard,
} from '../../../packages/core/src/purchase/simulate.ts'
import {
  notACardText,
  PURCHASE_HINTS,
  renderCashOffer,
  renderSimulation,
  WISH_ALREADY_DECIDED,
  whichCardText,
  wishBoughtText,
  wishGaveUpText,
  wishListText,
  wishSavedText,
  wishStillWantText,
  wishUndoneText,
} from '../../../packages/core/src/purchase/texts.ts'
import { isWishOpen, wishScoreboard } from '../../../packages/core/src/purchase/wishes.ts'
import { monthOf, monthRange, shiftMonth } from '../../../packages/core/src/ledger/month.ts'
import { HISTORY_MONTHS } from '../../../packages/core/src/dashboard/history.ts'
import { MAX_AMOUNT_CENTS } from '../../../packages/core/src/ledger/transaction.ts'
import type { Cents } from '../../../packages/core/src/money.ts'
import type { LocalDate } from '../../../packages/core/src/time.ts'
import type { WishCallback } from './callback.ts'
import { money } from './format.ts'
import { wishDecideKeyboard, wishSavedKeyboard, type InlineKeyboard } from './messages.ts'
import type { BotCard, BotContext, BotStore } from './store.ts'

/** O que o módulo precisa da sessão do bot. */
export interface PlannerSession {
  store: BotStore
  userId: string
  today: LocalDate
  send(text: string, keyboard?: InlineKeyboard): Promise<boolean>
  edit(messageId: number, text: string, keyboard?: InlineKeyboard): Promise<boolean>
  /** Id novo para o desejo (crypto.randomUUID no servidor). */
  newId(): string
}

const textCtx = (today: LocalDate) => ({ today, money })

function toSimulationCard(card: BotCard): SimulationCard {
  return {
    id: card.id,
    cycle: { closingDay: card.closingDay, dueDay: card.dueDay },
    openingBalanceCents: card.openingBalanceCents,
    limitCents: card.limitCents,
    entries: card.entries.map((e) => ({
      occurredOn: e.occurredOn,
      amountCents: e.amountCents,
      transferId: e.transferId,
      installmentGroupId: e.installmentGroupId,
      installmentNumber: e.installmentNumber,
      installmentCount: e.installmentCount,
      ...(e.description === null ? {} : { description: e.description }),
    })),
  }
}

interface Plan {
  item: string
  totalCents: Cents
  installments: number
  source: PaymentSource
  cardName: string | null
}

type PlanResult = { ok: true; plan: Plan } | { ok: false; text: string }

/**
 * De onde sai o dinheiro. Com parcelas (2x ou mais) ou com um cartão citado,
 * é cartão; sem cartão citado, vale o único cartão, ou a pergunta "qual?".
 * Sem parcelas e sem cartão, é à vista na conta.
 */
function planOf(
  item: string,
  totalCents: Cents,
  installments: number | null,
  accountId: string | null,
  ambiguous: boolean,
  context: BotContext,
  cards: readonly BotCard[],
): PlanResult {
  const cardNames = cards.map((c) => c.name)
  if (ambiguous) return { ok: false, text: whichCardText(cardNames) }
  // O core recusa parcela abaixo de 1 centavo (R$ 0,30 em 48x).
  if (totalCents < Math.max(installments ?? 1, 1))
    return { ok: false, text: PURCHASE_HINTS.tooSmall }
  const account = accountId === null ? undefined : context.accounts.find((a) => a.id === accountId)
  const wantsCard = installments !== null && installments >= 2
  let card: BotCard | undefined
  if (account !== undefined) {
    card = cards.find((c) => c.id === account.id)
    if (card === undefined && wantsCard) {
      return {
        ok: false,
        text: cards.length === 0 ? PURCHASE_HINTS.noCard : notACardText(account.name, cardNames),
      }
    }
  } else if (wantsCard) {
    if (cards.length === 0) return { ok: false, text: PURCHASE_HINTS.noCard }
    if (cards.length > 1) return { ok: false, text: whichCardText(cardNames) }
    card = cards[0]
  }
  if (card === undefined) {
    return {
      ok: true,
      plan: { item, totalCents, installments: 1, source: { kind: 'cash' }, cardName: null },
    }
  }
  return {
    ok: true,
    plan: {
      item,
      totalCents,
      installments: installments ?? 1,
      source: { kind: 'card', cardId: card.id },
      cardName: card.name,
    },
  }
}

async function loadSimulationBase(s: PlannerSession) {
  const month = monthOf(s.today)
  const [cards, snapshot] = await Promise.all([
    s.store.cardSnapshot(s.userId),
    s.store.monthSnapshot(
      s.userId,
      monthRange(shiftMonth(month, -HISTORY_MONTHS)).first,
      monthRange(month).first,
    ),
  ])
  const history = purchaseHistory({
    rows: snapshot.transactions,
    categories: snapshot.categories,
    reimbursements: snapshot.reimbursements,
    today: s.today,
    firstActivity: snapshot.firstActivity,
  })
  return { cards, history }
}

function simulate(
  plan: Plan,
  base: { cards: readonly BotCard[]; history: ReturnType<typeof purchaseHistory> },
  today: LocalDate,
  totalCents = plan.totalCents,
  installments = plan.installments,
  source = plan.source,
): Simulation {
  return simulatePurchase({
    plan: { totalCents, installments, purchasedOn: today },
    source,
    cards: base.cards.map(toSimulationCard),
    history: base.history,
    today,
  })
}

function endingLabel(cards: readonly BotCard[]) {
  return (groupId: string) => {
    for (const card of cards) {
      const found = card.entries.find(
        (e) => e.installmentGroupId === groupId && e.description !== null,
      )
      if (found?.description != null) return found.description
    }
    return undefined
  }
}

async function simulationText(
  s: PlannerSession,
  plan: Plan,
  question: Pick<PurchaseQuestion, 'cashCents' | 'discountBp'> | null,
): Promise<string> {
  const base = await loadSimulationBase(s)
  const sim = simulate(plan, base, s.today)
  const label = {
    item: plan.item,
    totalCents: plan.totalCents,
    installments: plan.installments,
    cardName: plan.cardName,
    endingLabel: endingLabel(base.cards),
  }
  const cashCents =
    question === null || plan.installments < 2
      ? null
      : (question.cashCents ??
        (question.discountBp === null
          ? null
          : cashWithDiscount(plan.totalCents, question.discountBp)))
  if (cashCents === null || cashCents <= 0) return renderSimulation(sim, label, textCtx(s.today))

  const offer = compareCashOffer({
    installmentTotalCents: plan.totalCents,
    installments: plan.installments,
    cashCents,
  })
  const cashSim = simulate(plan, base, s.today, cashCents, 1, { kind: 'cash' })
  const input = {
    cashCents,
    installmentTotalCents: plan.totalCents,
    installments: plan.installments,
  }
  if (offer.savingCents > 0 && cashSim.minSlackCents !== null && cashSim.minSlackCents < 0) {
    // À vista não cabe: a conta do parcelado vem junto, com o único emoji no fim.
    return `${renderCashOffer(offer, input, cashSim, { ...textCtx(s.today), emoji: false })}\n${renderSimulation(sim, label, textCtx(s.today))}`
  }
  return renderCashOffer(offer, input, cashSim, textCtx(s.today))
}

/** Responde uma frase de "antes de comprar". */
export async function onBeforeBuying(
  s: PlannerSession,
  phrase: BeforeBuyingPhrase,
  context: BotContext,
): Promise<void> {
  if (phrase.kind === 'wish') {
    // Valor fora da faixa nem vai ao banco: o erro de check ecoaria o nome no log.
    if (phrase.amountCents === null || phrase.amountCents > MAX_AMOUNT_CENTS) {
      await s.send(PURCHASE_HINTS.wishNoPrice)
      return
    }
    const id = s.newId()
    const accountId = phrase.account.kind === 'one' ? phrase.account.accountId : null
    const installments =
      phrase.installments !== null && phrase.installments >= 1 && phrase.installments <= 48
        ? phrase.installments
        : null
    const saved = await s.store.createWish(s.userId, {
      id,
      title: phrase.title,
      amountCents: phrase.amountCents,
      installmentCount: installments,
      accountId,
    })
    if (saved === null) {
      await s.send(PURCHASE_HINTS.wishNoPrice)
      return
    }
    await s.send(
      wishSavedText(phrase.title, phrase.amountCents, saved.remindOn, textCtx(s.today)),
      wishSavedKeyboard(id),
    )
    return
  }

  if (phrase.totalCents === null) {
    await s.send(PURCHASE_HINTS.noPrice)
    return
  }
  if (phrase.installments !== null && (phrase.installments < 1 || phrase.installments > 48)) {
    await s.send(PURCHASE_HINTS.tooManyInstallments)
    return
  }
  const cards = await s.store.cardSnapshot(s.userId)
  const result = planOf(
    phrase.item,
    phrase.totalCents,
    phrase.installments,
    phrase.account.kind === 'one' ? phrase.account.accountId : null,
    phrase.account.kind === 'ambiguous',
    context,
    cards,
  )
  if (!result.ok) {
    await s.send(result.text)
    return
  }
  await s.send(await simulationText(s, result.plan, phrase))
}

/** A simulação de um desejo guardado ("Ver se cabe" e "Ainda quero"). */
async function wishSimulation(
  s: PlannerSession,
  wish: {
    title: string
    amountCents: Cents
    installmentCount: number | null
    accountId: string | null
  },
): Promise<string> {
  const [context, cards] = await Promise.all([
    s.store.context(s.userId),
    s.store.cardSnapshot(s.userId),
  ])
  const result = planOf(
    wish.title,
    wish.amountCents,
    wish.installmentCount,
    wish.accountId,
    false,
    context,
    cards,
  )
  if (!result.ok) return result.text
  return simulationText(s, result.plan, null)
}

/** Os botões da geladeira. */
export async function onWishButton(
  s: PlannerSession,
  messageId: number,
  cb: WishCallback,
): Promise<void> {
  const ctx = textCtx(s.today)
  switch (cb.action) {
    case 'v': {
      const wish = await s.store.wish(s.userId, cb.wishId)
      if (wish === null) {
        await s.send(WISH_ALREADY_DECIDED)
        return
      }
      await s.send(await wishSimulation(s, wish))
      return
    }
    case 'u': {
      const wish = await s.store.wish(s.userId, cb.wishId)
      // Já saiu da geladeira (toque repetido): a mensagem já diz "Tirei…".
      if (wish === null) return
      const result = await s.store.undoWish(s.userId, cb.wishId)
      await s.edit(
        messageId,
        result === 'deleted' ? wishUndoneText(wish.title) : WISH_ALREADY_DECIDED,
      )
      return
    }
    case 'q':
    case 'g':
    case 'c': {
      const status = cb.action === 'q' ? 'still_want' : cb.action === 'g' ? 'gave_up' : 'bought'
      const decided = await s.store.decideWish(s.userId, cb.wishId, status)
      // Toque repetido no mesmo botão reescreve a mesma resposta (sem perder o
      // placar); botão de outra decisão avisa que já foi resolvido.
      if (decided === null || (!decided.changed && decided.status !== status)) {
        await s.edit(messageId, WISH_ALREADY_DECIDED)
        return
      }
      if (status === 'still_want') {
        await s.edit(
          messageId,
          wishStillWantText(decided.title, decided.amountCents, ctx),
          wishDecideKeyboard(cb.wishId),
        )
        if (decided.changed) await s.send(await wishSimulation(s, decided))
        return
      }
      if (status === 'bought') {
        await s.edit(messageId, wishBoughtText(decided.title, ctx))
        return
      }
      const all = await s.store.wishes(s.userId)
      const board = wishScoreboard(all, s.today.slice(0, 4))
      await s.edit(messageId, wishGaveUpText(decided.amountCents, board.gaveUpCents, ctx))
      return
    }
  }
}

/** /geladeira: os desejos abertos e o placar do ano. */
export async function onWishList(s: PlannerSession): Promise<void> {
  const all = await s.store.wishes(s.userId)
  const open = all
    .filter((w) => isWishOpen(w.status))
    .map((w) => ({
      ...w,
      status: w.status === 'still_want' ? ('still_want' as const) : ('waiting' as const),
    }))
  const board = wishScoreboard(all, s.today.slice(0, 4))
  await s.send(wishListText(open, board.gaveUpCents, textCtx(s.today)))
}
