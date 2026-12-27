/**
 * Textos da caixa "Lance ou pergunte" (ADR 0019). Mesmo tom do bot: curto, com
 * o próximo passo e sem bronca.
 */
import type { PhraseFailure } from '@financas/core'

import type { LedgerErrorCode } from '../../ledger/domain/errors.ts'

export const ENTRY_EXAMPLE = 'almoço 32 inter'
export const QUESTION_EXAMPLE = 'quanto gastei com mercado esse mês?'

/** A nota de baixo da resposta: quem entendeu a pergunta (ADR 0019 e 0023). */
export function answerNote(how: { byAi: boolean; partial: boolean }): string | null {
  if (how.byAi) return 'Entendi a pergunta com a ajuda da IA.'
  if (how.partial)
    return `Respondi a parte que entendi. Se era outra coisa, tente assim: ${QUESTION_EXAMPLE}`
  return null
}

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
    case 'transfer':
      return 'Dinheiro entre suas contas não é gasto. Vai pelo botão Lançar, em Transferência.'
    case 'card_payment':
      return 'Pagar a fatura não é gasto novo. Vai pelo botão Lançar, em Transferência, para o cartão.'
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

/**
 * Frase sem valor e sem cara de pergunta ("almoço inter") que ninguém
 * entendeu: pode ser um gasto sem o valor ou uma pergunta (ADR 0023).
 */
export function bareTextFailureMessage(error: LedgerErrorCode | 'not_understood'): string {
  const base = `Essa eu não entendi. Se for um gasto, falta o valor: ${ENTRY_EXAMPLE}. Se for pergunta, tente: ${QUESTION_EXAMPLE}`
  if (error === 'not_understood' || error === 'ai_unavailable') return base
  const note = aiNote(error)
  return note === null ? base : `${base} ${note}`
}

export function questionFailureMessage(error: LedgerErrorCode | 'not_understood'): string {
  const base = `Essa eu não entendi. Tente assim: ${QUESTION_EXAMPLE}`
  if (error === 'not_understood' || error === 'ai_unavailable') return base
  const note = aiNote(error)
  return note === null ? base : `${base} ${note}`
}

/** Textos do compartilhar do Android (fatia 13b). Nada é lançado sem o toque. */
export const SHARE_TEXTS = {
  badge: 'Do compartilhar · ainda não lançado',
  previewNote: 'Veio do compartilhar. Confira antes de lançar: nada foi gravado ainda.',
  received: 'Ver o texto recebido',
  adjust: 'Ajuste a frase e toque em Enviar.',
  expired: 'O texto compartilhado expirou por segurança. Compartilhe de novo.',
  linkOnly: `Recebi só um link, e link não vira lançamento. Escreva o gasto aqui: ${ENTRY_EXAMPLE}`,
  empty: `Não chegou texto nenhum. Compartilhe de novo ou escreva aqui: ${ENTRY_EXAMPLE}`,
  noAmount: `Não achei o valor nesse texto. Escreva o gasto aqui: ${ENTRY_EXAMPLE}`,
  manyAmounts: `Achei mais de um valor nesse texto. Escreva o gasto aqui: ${ENTRY_EXAMPLE}`,
  noAccounts:
    'O texto que você compartilhou não foi lançado: cadastre uma conta e compartilhe de novo.',
  signInTitle: 'Texto recebido',
  signIn: 'Entre para conferir o que você compartilhou. Nada é lançado sem o seu toque.',
  mfa: 'Confirme o código para ver o texto que você compartilhou.',
} as const

export function sharedFailureMessage(
  reason: 'empty' | 'link_only' | 'no_amount' | 'many_amounts',
): string {
  switch (reason) {
    case 'empty':
      return SHARE_TEXTS.empty
    case 'link_only':
      return SHARE_TEXTS.linkOnly
    case 'no_amount':
      return SHARE_TEXTS.noAmount
    case 'many_amounts':
      return SHARE_TEXTS.manyAmounts
  }
}
