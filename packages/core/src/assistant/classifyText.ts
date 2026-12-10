/**
 * Lançamento ou pergunta? (ADR 0009 e 0019). A caixa do app e o bot recebem
 * os dois no mesmo lugar: "almoço 32 inter" lança, "quanto gastei com
 * mercado?" pergunta. Regra simples e local, sem IA.
 */
import { normalizeText } from '../import/normalize.ts'

export type TextKind = 'entry' | 'question'

/** Palavras que abrem uma pergunta. "recebi" e "gastei" ficam de fora: "recebi 800 freela" é lançamento. */
const QUESTION_WORDS = new Set([
  'quanto',
  'quanta',
  'quantos',
  'quantas',
  'qual',
  'quais',
  'como',
  'onde',
  'quando',
  'cade',
  'saldo',
])

export function classifyText(text: string): TextKind {
  const trimmed = text.trim()
  if (trimmed.endsWith('?')) return 'question'
  const [first = ''] = normalizeText(trimmed).split(' ')
  return QUESTION_WORDS.has(first) ? 'question' : 'entry'
}
