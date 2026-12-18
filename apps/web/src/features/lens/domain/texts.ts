/**
 * Textos da lupa (ADR 0037). Todo texto da tela sai daqui ou do catálogo:
 * nada do que a IA escreve aparece para a pessoa.
 */
import type { CatalogEntry, LensAnswer } from '@financas/core'

import type { LedgerErrorCode } from '../../ledger/domain/errors.ts'

export const LENS_TEXTS = {
  open: 'Buscar no app',
  title: 'Lupa',
  inputLabel: 'O que você quer ver?',
  placeholder: 'Ex.: qual foi meu dia mais gastão?',
  empty: 'Pergunte do seu jeito, e eu mostro a tela que responde.',
  askAi: 'Perguntar à IA',
  asking: 'Perguntando à IA…',
  quota: 'Cada pergunta à IA conta uma das 40 do dia.',
  open_: 'Abrir',
  soon: 'em breve',
  results: 'Telas',
  aiSettings: 'Ajustes › IA',
} as const

/** A frase que abre o resultado, lida pela região aria-live. */
export function lensHeadline(
  answer: LensAnswer,
  byId: ReadonlyMap<string, CatalogEntry>,
  byAi: boolean,
): string {
  const match = answer.match === null ? undefined : byId.get(answer.match)
  const excluded = answer.excluded === null ? undefined : byId.get(answer.excluded)

  if (excluded?.excludedReason !== undefined) {
    const tail = answer.alternatives.length > 0 ? ' Estas são as mais parecidas.' : ''
    return `Isso o Fin4n não mostra, porque ${excluded.excludedReason}.${tail}`
  }
  if (match !== undefined && answer.coverage === 'exact') {
    return match.status === 'ready'
      ? `Achei: ${match.title}.`
      : `A tela certa é ${match.title}, que ainda está em construção.`
  }
  if (match !== undefined && byAi) {
    return match.status === 'ready'
      ? `Não tem exatamente isso. A tela mais perto é ${match.title}.`
      : `A tela mais perto é ${match.title}, que ainda está em construção.`
  }
  if (match !== undefined) return 'Pelas palavras, estas são as telas mais parecidas.'
  if (answer.alternatives.length > 0)
    return 'Ainda não tem uma tela para isso. Estas são as mais parecidas.'
  return byAi
    ? 'Ainda não tem uma tela para isso no Fin4n.'
    : 'Não achei nenhuma tela com essas palavras.'
}

/** Aviso quando a IA não pôde responder; a lupa segue com o resultado local. */
export function lensAiNote(error: LedgerErrorCode): string {
  switch (error) {
    case 'ai_off':
      return 'A IA está desligada. Mostro o que achei aqui mesmo; para ligar, vá em'
    case 'rate_limited':
      return 'A IA já ajudou bastante hoje; amanhã ela volta. Mostro o que achei aqui mesmo.'
    case 'network':
      return 'Sem conexão para chamar a IA agora. Mostro o que achei aqui mesmo.'
    default:
      return 'Não consegui falar com a IA agora. Mostro o que achei aqui mesmo.'
  }
}
