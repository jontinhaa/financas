/**
 * Geladeira de desejos (ADR 0026): em vez de comprar na hora, guarda o
 * desejo; dias depois a Preguiça pergunta se ainda quer. As desistências
 * viram o placar do ano.
 */
import { sumCents, type Cents } from '../money.ts'
import { addDays, type LocalDate } from '../time.ts'

/** Em quantos dias a geladeira pergunta, por padrão. */
export const WISH_REMIND_DAYS = 7

export const WISH_STATUSES = ['waiting', 'still_want', 'gave_up', 'bought'] as const
export type WishStatus = (typeof WISH_STATUSES)[number]

/** Para onde um botão leva o desejo: só sai de "esperando" ou "ainda quero". */
export type WishDecision = Exclude<WishStatus, 'waiting'>

export interface WishScoreItem {
  amountCents: Cents
  status: WishStatus
  /** Dia da decisão em Belém; null = ainda esperando. */
  decidedOn: LocalDate | null
}

/** Dia padrão da pergunta para um desejo guardado hoje. */
export function defaultRemindOn(today: LocalDate): LocalDate {
  return addDays(today, WISH_REMIND_DAYS)
}

/** Um desejo ainda pode ser decidido (os botões valem)? */
export function isWishOpen(status: WishStatus): boolean {
  return status === 'waiting' || status === 'still_want'
}

export interface WishScoreboard {
  /** Soma dos desejos que esfriaram no ano. */
  gaveUpCents: Cents
  gaveUpCount: number
}

/** Placar do ano (de Belém): o que a pessoa deixou de gastar. */
export function wishScoreboard(wishes: readonly WishScoreItem[], year: string): WishScoreboard {
  const gaveUp = wishes.filter(
    (w) => w.status === 'gave_up' && w.decidedOn !== null && w.decidedOn.slice(0, 4) === year,
  )
  return { gaveUpCents: sumCents(gaveUp.map((w) => w.amountCents)), gaveUpCount: gaveUp.length }
}
