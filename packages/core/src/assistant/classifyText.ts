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

/**
 * Números por extenso que a IA sabe ler num lançamento ("almoço trinta
 * reais"). Frase sem algarismo e sem nenhum deles não tem valor, então não
 * é lançamento (ADR 0023): "a minha namorada" é conversa.
 */
const NUMBER_WORDS = new Set([
  'dois',
  'duas',
  'tres',
  'quatro',
  'cinco',
  'seis',
  'sete',
  'oito',
  'nove',
  'dez',
  'onze',
  'doze',
  'treze',
  'quatorze',
  'catorze',
  'quinze',
  'dezesseis',
  'dezessete',
  'dezoito',
  'dezenove',
  'vinte',
  'trinta',
  'quarenta',
  'cinquenta',
  'sessenta',
  'setenta',
  'oitenta',
  'noventa',
  'cem',
  'cento',
  'duzentos',
  'trezentos',
  'quatrocentos',
  'quinhentos',
  'seiscentos',
  'setecentos',
  'oitocentos',
  'novecentos',
  'mil',
  'real',
  'reais',
  'conto',
  'contos',
  'pila',
  'pilas',
])

/**
 * Tem cara de pergunta: termina com "?" ou abre com palavra de pergunta.
 * Frase que só virou pergunta por não ter valor ("almoço inter") pode ser um
 * gasto sem o valor: quem não a entender mostra as duas dicas (ADR 0023).
 */
export function looksLikeQuestion(text: string): boolean {
  const trimmed = text.trim()
  if (trimmed.endsWith('?')) return true
  return QUESTION_WORDS.has(normalizeText(trimmed).split(' ')[0] ?? '')
}

export function classifyText(text: string): TextKind {
  const trimmed = text.trim()
  if (trimmed === '') return 'entry'
  if (trimmed.endsWith('?')) return 'question'
  const words = normalizeText(trimmed).split(' ')
  if (QUESTION_WORDS.has(words[0] ?? '')) return 'question'
  const hasAmount = /\d/.test(trimmed) || words.some((w) => NUMBER_WORDS.has(w))
  return hasAmount ? 'entry' : 'question'
}
