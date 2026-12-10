/**
 * Textos da caixa "Lance ou pergunte" (ADR 0019). Mesmo tom do bot: curto, com
 * o próximo passo e sem bronca.
 */
import type { PhraseFailure } from '@financas/core'

import type { LedgerErrorCode } from '../../ledger/domain/errors.ts'

export const ENTRY_EXAMPLE = 'almoço 32 inter'
export const QUESTION_EXAMPLE = 'quanto gastei com mercado esse mês?'

function list(names: readonly string[]): string {
  if (names.length <= 1) return names.join('')
  return `${names.slice(0, -1).join(', ')} e ${names.at(-1) ?? ''}`
}

export function phraseFailureMessage(
  reason: PhraseFailure,
  accountNames: readonly string[],
): string {
  switch (reason) {
    case 'empty':
    case 'no_amount':
      return `Não achei o valor. Tente assim: ${ENTRY_EXAMPLE}`
    case 'too_long':
      return `Frase longa demais. Escreva só o gasto: ${ENTRY_EXAMPLE}`
    case 'ambiguous_amount':
      return `Vi mais de um número na frase. Deixe um valor só: ${ENTRY_EXAMPLE}`
    case 'installments':
      return 'Compra parcelada vai pelo botão Lançar, escolhendo o cartão e as parcelas.'
    case 'invalid_date':
      return 'Essa data não existe. Tente ontem, dia 5 ou 05/12.'
    case 'future_date':
      return 'Essa data ainda não chegou. Tente ontem, dia 5 ou 05/12.'
    case 'no_description':
      return `Faltou dizer o que foi. Tente assim: ${ENTRY_EXAMPLE}`
    case 'ambiguous_account':
      return `Esse nome bate com mais de uma conta. Use o nome inteiro: ${list(accountNames)}.`
    case 'needs_account':
      return accountNames.length === 0
        ? 'Cadastre uma conta antes de lançar: é nela que o valor entra ou sai.'
        : `Em qual conta? Escreva o nome dela na frase: ${list(accountNames)}.`
  }
}

/** O que dizer quando a IA não pôde ajudar, depois da dica do parser. */
export function aiNote(error: LedgerErrorCode): string | null {
  switch (error) {
    case 'ai_off':
      return 'Se quiser, ligue a IA em Ajustes › IA: ela tenta entender frases assim.'
    case 'rate_limited':
      return 'A IA já ajudou bastante hoje; amanhã ela volta.'
    case 'network':
      return 'Sem conexão para chamar a IA agora.'
    default:
      return null
  }
}

export function questionFailureMessage(error: LedgerErrorCode | 'not_understood'): string {
  const base = `Essa eu não entendi. Tente assim: ${QUESTION_EXAMPLE}`
  if (error === 'not_understood' || error === 'ai_unavailable') return base
  const note = aiNote(error)
  return note === null ? base : `${base} ${note}`
}
