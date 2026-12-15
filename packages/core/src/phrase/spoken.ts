/**
 * Frase falada (áudio do Telegram transcrito, fatia 13) antes do parser.
 *
 * A transcrição às vezes escreve "R$ 40,00" e às vezes "quarenta reais". Aqui
 * o texto falado vira o texto que o parser de frase já entende, sem IA e sem
 * rede (regra 6). Só para áudio: num texto digitado, "Bar Dois Irmãos 30"
 * perderia o nome. Por isso os números por extenso só viram algarismos quando a
 * frase não tem nenhum algarismo (exceto em "dia cinco").
 */
import { normalizeText } from '../import/normalize.ts'

type NumberClass = 'unit' | 'ten' | 'hundred'

const UNITS: Readonly<Record<string, number>> = {
  um: 1,
  uma: 1,
  dois: 2,
  duas: 2,
  tres: 3,
  quatro: 4,
  cinco: 5,
  seis: 6,
  sete: 7,
  oito: 8,
  nove: 9,
  dez: 10,
  onze: 11,
  doze: 12,
  treze: 13,
  quatorze: 14,
  catorze: 14,
  quinze: 15,
  dezesseis: 16,
  dezessete: 17,
  dezoito: 18,
  dezenove: 19,
}

const TENS: Readonly<Record<string, number>> = {
  vinte: 20,
  trinta: 30,
  quarenta: 40,
  cinquenta: 50,
  sessenta: 60,
  setenta: 70,
  oitenta: 80,
  noventa: 90,
}

const HUNDREDS: Readonly<Record<string, number>> = {
  cem: 100,
  cento: 100,
  duzentos: 200,
  duzentas: 200,
  trezentos: 300,
  trezentas: 300,
  quatrocentos: 400,
  quatrocentas: 400,
  quinhentos: 500,
  quinhentas: 500,
  seiscentos: 600,
  seiscentas: 600,
  setecentos: 700,
  setecentas: 700,
  oitocentos: 800,
  oitocentas: 800,
  novecentos: 900,
  novecentas: 900,
}

/**
 * Números por extenso (sem "um" e "uma", que quase sempre são artigo). O
 * `classifyText` usa a mesma lista para saber se uma frase tem valor.
 */
export const SPOKEN_NUMBER_WORDS: ReadonlySet<string> = new Set(
  [...Object.keys(UNITS), ...Object.keys(TENS), ...Object.keys(HUNDREDS), 'mil'].filter(
    (w) => w !== 'um' && w !== 'uma',
  ),
)

function classOf(word: string): { cls: NumberClass; value: number } | null {
  const unit = UNITS[word]
  if (unit !== undefined) return { cls: 'unit', value: unit }
  const ten = TENS[word]
  if (ten !== undefined) return { cls: 'ten', value: ten }
  const hundred = HUNDREDS[word]
  if (hundred !== undefined) return { cls: 'hundred', value: hundred }
  return null
}

const isNumberWord = (word: string) => word === 'mil' || classOf(word) !== null

interface Piece {
  /** Pontuação antes da palavra ("(" em "(quarenta"). */
  lead: string
  /** A palavra sem pontuação nas pontas. */
  core: string
  /** Pontuação depois ("," em "quarenta,"). */
  tail: string
  /** Minúscula e sem acento, para comparar. */
  norm: string
}

function split(text: string): Piece[] {
  return text
    .split(/\s+/)
    .filter((w) => w !== '')
    .map((word) => {
      const match = /^([^\p{L}\p{N}]*)(.*?)([^\p{L}\p{N}]*)$/u.exec(word)
      const lead = match?.[1] ?? ''
      const core = match?.[2] ?? word
      const tail = match?.[3] ?? ''
      return { lead, core, tail, norm: normalizeText(core) }
    })
}

/**
 * Lê um número por extenso a partir de `start`. Devolve o valor e quantas
 * peças usou, ou null. Cada parte só entra se for menor que a anterior:
 * "quarenta e dois e cinquenta" para em 42 (o "e cinquenta" é outro número).
 */
function readNumber(
  pieces: readonly Piece[],
  start: number,
): { value: number; used: number } | null {
  let thousands = 0
  let current = 0
  let last: NumberClass | 'thousand' | null = null
  let used = 0
  let i = start

  const accepts = (word: string): boolean => {
    if (word === 'mil') return last !== 'thousand' && thousands === 0
    const found = classOf(word)
    if (found === null) return false
    if (last === null || last === 'thousand') return true
    if (last === 'hundred') return found.cls !== 'hundred' && current % 100 === 0
    if (last === 'ten') return found.cls === 'unit' && found.value < 10
    return false
  }

  while (i < pieces.length) {
    const piece = pieces[i]
    if (piece === undefined) break
    // Pontuação no meio corta o número ("quarenta, e dois").
    if (used > 0 && pieces[i - 1]?.tail !== '') break
    if (piece.lead !== '' && used > 0) break

    let word = piece.norm
    let step = 1
    if (word === 'e' && used > 0) {
      const next = pieces[i + 1]
      if (next === undefined || piece.tail !== '' || next.lead !== '') break
      word = next.norm
      step = 2
    }
    if (!accepts(word)) break

    if (word === 'mil') {
      thousands = (current === 0 ? 1 : current) * 1000
      current = 0
      last = 'thousand'
    } else {
      const found = classOf(word)
      if (found === null) break
      current += found.value
      last = found.cls
    }
    used += step
    i += step
  }

  if (used === 0) return null
  return { value: thousands + current, used }
}

/** "um" e "uma" só são número antes de "real", "reais" ou "mil" (ou depois de "dia"). */
function startsNumber(pieces: readonly Piece[], index: number, afterDay: boolean): boolean {
  const piece = pieces[index]
  if (piece === undefined || !isNumberWord(piece.norm)) return false
  if (piece.norm !== 'um' && piece.norm !== 'uma') return true
  if (afterDay) return true
  const next = pieces[index + 1]?.norm ?? ''
  return piece.tail === '' && ['real', 'reais', 'mil'].includes(next)
}

function convertWords(text: string): string {
  const pieces = split(text)
  const onlyAfterDay = /\d/.test(text)
  const out: string[] = []
  let i = 0
  while (i < pieces.length) {
    const piece = pieces[i]
    if (piece === undefined) break
    const afterDay = pieces[i - 1]?.norm === 'dia' && pieces[i - 1]?.tail === ''
    const allowed = onlyAfterDay ? afterDay : true
    if (allowed && startsNumber(pieces, i, afterDay)) {
      const number = readNumber(pieces, i)
      if (number !== null) {
        const lastPiece = pieces[i + number.used - 1]
        out.push(`${piece.lead}${String(number.value)}${lastPiece?.tail ?? ''}`)
        i += number.used
        continue
      }
    }
    out.push(`${piece.lead}${piece.core}${piece.tail}`)
    i += 1
  }
  return out.join(' ')
}

/** Frase falada → frase que o parser entende. */
export function normalizeSpokenEntry(text: string): string {
  let result = convertWords(text.trim().replace(/\s+/g, ' '))
  // "40 reais e 50 centavos" → "40,50 reais".
  result = result.replace(
    /\b(\d+)\s+reais\s+e\s+(\d{1,2})\s+centavos?\b/giu,
    (_, reais: string, cents: string) => `${reais},${cents.padStart(2, '0')} reais`,
  )
  // "em 3 vezes" → "3x" (parcelado fica para o app; o parser avisa).
  result = result.replace(/(?:\bem\s+)?\b(\d{1,2})\s+vezes\b/giu, '$1x')
  return result
}

/** Frases que a transcrição inventa no silêncio ou no ruído. */
const HALLUCINATIONS = [
  'obrigado',
  'obrigada',
  'obrigado por assistir',
  'obrigada por assistir',
  'tchau',
  'inscreva se no canal',
]
const HALLUCINATION_PREFIXES = [
  'legendas pela comunidade',
  'legenda adriana',
  'obrigado por assistir',
]

/**
 * A transcrição parece ruído, não fala: vazia, uma palavra só sem número ou uma
 * das frases que o modelo inventa no silêncio. Aí o bot pede de novo, sem gastar
 * IA com isso.
 */
export function isLikelyHallucination(text: string): boolean {
  const norm = normalizeText(text)
  if (norm === '') return true
  if (HALLUCINATIONS.includes(norm)) return true
  if (HALLUCINATION_PREFIXES.some((p) => norm.startsWith(p))) return true
  const words = norm.split(' ')
  if (words.length < 2 && !/\d/.test(norm) && !SPOKEN_NUMBER_WORDS.has(words[0] ?? '')) return true
  return false
}
