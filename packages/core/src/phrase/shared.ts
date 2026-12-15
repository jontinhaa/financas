/**
 * Texto que chega pelo "compartilhar" do Android (fatia 13b). Vira uma frase
 * candidata para a caixa "Lance ou pergunte", nunca um lançamento direto.
 *
 * Um comprovante traz nome de terceiro, CPF mascarado, banco, data, hora e o
 * ID da transação. Nada disso pode chegar à caixa: de lá, o texto poderia ir
 * à IA (regra 5). Por isso, de um texto que não é uma frase curta, sai só o
 * valor marcado com "R$" ou "Valor", e só quando ele é um só.
 */
import { PHRASE_MAX_LENGTH } from './entryPhrase.ts'

/** Até onde o texto compartilhado é lido (o service worker também corta aqui). */
export const SHARED_TEXT_MAX_LENGTH = 2000

/** Frase curta o bastante para ir como está ("almoço 32 inter"). */
const SHORT_PHRASE = 120

export type SharedTextResult =
  | { ok: true; phrase: string }
  | { ok: false; reason: 'empty' | 'link_only' | 'no_amount' | 'many_amounts' }

const URL_ONLY = /^(?:https?:\/\/\S+\s*)+$/i
// "1.234,56", "1.234", "32,00", "32,5", "12.50", "32". Como no parseBRL, o
// ponto com 3 dígitos é milhar e com 1 ou 2 é decimal. Nunca para no meio de
// um número ("R$ 1.234" não vira 1, "R$ 12.50" não vira 12).
const MONEY = String.raw`(\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?|\d+(?:[.,]\d{1,2})?)`
const MARKED = new RegExp(
  String.raw`(?:R\$|valor(?:\s+de)?\s*:?\s*(?:R\$)?)\s*${MONEY}(?![\d/:]|[.,]\d)`,
  'gi',
)

export function phraseFromSharedText(input: string): SharedTextResult {
  const text = input.slice(0, SHARED_TEXT_MAX_LENGTH).trim()
  if (text === '') return { ok: false, reason: 'empty' }
  if (URL_ONLY.test(text)) return { ok: false, reason: 'link_only' }

  const oneLine = text.replace(/\s+/g, ' ')
  const numbers = oneLine.match(/\d[\d.,]*/g) ?? []
  if (
    oneLine.length <= SHORT_PHRASE &&
    oneLine.length <= PHRASE_MAX_LENGTH &&
    numbers.length === 1
  ) {
    return { ok: true, phrase: oneLine }
  }

  const values = new Set<string>()
  for (const match of oneLine.matchAll(MARKED)) {
    const value = match[1]
    if (value !== undefined) values.add(value)
  }
  const [only, ...others] = [...values]
  if (only === undefined) return { ok: false, reason: 'no_amount' }
  if (others.length > 0) return { ok: false, reason: 'many_amounts' }
  return { ok: true, phrase: only }
}
