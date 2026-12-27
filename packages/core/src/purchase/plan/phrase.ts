/**
 * Da frase ao plano (ADR 0042), sem IA (regra 6): "quero um carro", "viagem pro
 * Chile em julho", "trocar de celular", "juntar 15 mil pra uma moto".
 *
 * O que não dá para saber fica vazio e vira pergunta; nada é completado por
 * chute. Todo valor passa pelo parseBRL.
 */
import { normalizeText } from '../../import/normalize.ts'
import { isYearMonth, monthOf, shiftMonth, type YearMonth } from '../../ledger/month.ts'
import { parseBRL, type Cents } from '../../money.ts'
import type { LocalDate } from '../../time.ts'
import { WISH_TITLE_MAX_LENGTH } from '../phrase.ts'
import { planQuestions, WHAT_QUESTION } from './questions.ts'
import type { PlanDetails, PlanKind, PlanQuestion } from './types.ts'

export interface PlanDraft {
  /** Vazio = a frase não disse o quê ("quero comprar uma coisa"). */
  title: string
  kind: PlanKind
  priceCents: Cents | null
  targetMonth: YearMonth | null
  /** "Trocar de celular": pode haver um antigo para vender. */
  replaces: boolean
  details: PlanDetails
}

const KIND_WORDS: Record<Exclude<PlanKind, 'generic'>, readonly string[]> = {
  car: [
    'carro',
    'carros',
    'automovel',
    'suv',
    'hatch',
    'sedan',
    'picape',
    'caminhonete',
    'onix',
    'hb20',
    'gol',
    'uno',
    'palio',
    'corolla',
    'civic',
    'strada',
    'kwid',
    'mobi',
    'argo',
    'polo',
    'creta',
    'compass',
    'celta',
    'sandero',
    'fiesta',
    'hilux',
    'saveiro',
    'tracker',
    'renegade',
  ],
  motorcycle: [
    'moto',
    'motos',
    'motocicleta',
    'scooter',
    'biz',
    'titan',
    'bros',
    'xre',
    'nmax',
    'pcx',
    'lander',
  ],
  trip: [
    'viagem',
    'viajar',
    'ferias',
    'passagem',
    'passagens',
    'mochilao',
    'intercambio',
    'cruzeiro',
    'conhecer',
  ],
  electronics: [
    'celular',
    'smartphone',
    'iphone',
    'galaxy',
    'notebook',
    'macbook',
    'computador',
    'pc',
    'tv',
    'televisao',
    'tablet',
    'ipad',
    'monitor',
    'fone',
    'camera',
    'videogame',
    'console',
    'ps5',
    'playstation',
    'xbox',
    'impressora',
    'smartwatch',
    'relogio',
  ],
  home_item: [
    'geladeira',
    'fogao',
    'sofa',
    'cama',
    'colchao',
    'mesa',
    'cadeira',
    'armario',
    'guarda',
    'microondas',
    'lavadora',
    'ventilador',
    'freezer',
    'estante',
  ],
  course: ['curso', 'faculdade', 'pos', 'mba', 'mestrado', 'certificacao', 'graduacao'],
  property: ['casa', 'apartamento', 'ape', 'terreno', 'imovel', 'lote', 'kitnet'],
}
const KIND_PHRASES: readonly [string, PlanKind][] = [
  ['ar condicionado', 'home_item'],
  ['maquina de lavar', 'home_item'],
  ['pos graduacao', 'course'],
]

/** O tipo pela primeira palavra conhecida: "mesa pro computador" é mesa. */
export function planKindOf(text: string): PlanKind {
  const norm = normalizeText(text)
  for (const [phrase, kind] of KIND_PHRASES) if (` ${norm} `.includes(` ${phrase} `)) return kind
  for (const word of norm.split(' ')) {
    for (const [kind, words] of Object.entries(KIND_WORDS) as [PlanKind, readonly string[]][]) {
      if (words.includes(word)) return kind
    }
  }
  return 'generic'
}

/** Sem acento e com o mesmo comprimento, para os índices valerem no original. */
function plain(text: string): string {
  return Array.from(text)
    .map((char) => char.normalize('NFD').replace(/\p{M}/gu, '') || char)
    .join('')
    .toLowerCase()
}

const MONTHS = [
  'janeiro',
  'fevereiro',
  'marco',
  'abril',
  'maio',
  'junho',
  'julho',
  'agosto',
  'setembro',
  'outubro',
  'novembro',
  'dezembro',
]
const NUMBER_WORDS: Record<string, number> = {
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
}

const MONTH_NAMES = MONTHS.join('|')
const NAMED_MONTH = new RegExp(
  `\\b(?:(?:em|ate|para|pra|no mes de|no|la em)\\s+)?(${MONTH_NAMES})\\b(?:\\s+(?:de\\s+|do\\s+)?(\\d{4}|ano que vem)\\b)?`,
)
const IN_MONTHS = new RegExp(
  `\\b(?:em|daqui a|dentro de|nos proximos|ate)\\s+(\\d{1,3}|${Object.keys(NUMBER_WORDS).join('|')})\\s+(mes|meses|ano|anos)\\b`,
)

interface Found {
  month: YearMonth
  start: number
  end: number
}

/** O mês citado; mês sem ano é o próximo que vem. */
function findTarget(text: string, today: LocalDate): Found | null {
  const current = monthOf(today)
  const at = (match: RegExpExecArray, month: YearMonth): Found => ({
    month,
    start: match.index,
    end: match.index + match[0].length,
  })
  const relative = IN_MONTHS.exec(text)
  if (relative !== null) {
    const count = NUMBER_WORDS[relative[1] ?? ''] ?? Number(relative[1])
    const total = relative[2]?.startsWith('ano') === true ? count * 12 : count
    if (total >= 1 && total <= 600) return at(relative, shiftMonth(current, total))
  }
  const named = NAMED_MONTH.exec(text)
  if (named !== null) {
    const mm = String(MONTHS.indexOf(named[1] ?? '') + 1).padStart(2, '0')
    const thisYear = Number(current.slice(0, 4))
    const said = named[2]
    let year = said === 'ano que vem' ? thisYear + 1 : said === undefined ? thisYear : Number(said)
    if (said === undefined && `${String(year)}-${mm}` < current) year += 1
    const month = `${String(year)}-${mm}`
    if (isYearMonth(month) && month >= current) return at(named, month)
  }
  const next = /\b(?:no |pro |para o )?mes que vem\b/.exec(text)
  if (next !== null) return at(next, shiftMonth(current, 1))
  const nextYear = /\b(?:no |pro |para o |ate o )?ano que vem\b/.exec(text)
  if (nextYear !== null) return at(nextYear, `${String(Number(current.slice(0, 4)) + 1)}-12`)
  const yearEnd = /\b(?:no |ate o |pro |ate )?(?:fim|final) do ano\b/.exec(text)
  if (yearEnd !== null) return at(yearEnd, `${current.slice(0, 4)}-12`)
  return null
}

const NUMBER =
  /((?:\b(?:de|por|uns|umas|cerca de|custa|custando|no valor de|ate|com)\s+)*)(r\$\s*)?(?<![\w.,])(\d[\d.,]*\d|\d)(?:\s*(mil|k|reais|real|conto|contos)\b)?(?!\w)/g
const INSTALLMENTS =
  /\b(\d{1,3})\s*(?:x|vezes|parcelas)\b(?:\s+(?:de|por)\s+(?:r\$\s*)?(\d[\d.,]*\d|\d))?/

interface FoundPrice {
  cents: Cents
  /** Tem "R$", "mil", "reais" ou "de/por" junto: é preço, não parte do nome. */
  marked: boolean
  /** Tem "R$", "mil" ou "reais": nem parece ano. */
  explicit: boolean
  start: number
  end: number
}

function findPrices(text: string): FoundPrice[] {
  const found: FoundPrice[] = []
  for (const match of text.matchAll(NUMBER)) {
    const [whole, before = '', currency, digits = '', unit] = match
    const reais = parseBRL(digits)
    if (reais === null || reais <= 0) continue
    const cents = unit === 'mil' || unit === 'k' ? reais * 1000 : reais
    if (!Number.isSafeInteger(cents)) continue
    const explicit = currency !== undefined || unit !== undefined
    found.push({
      cents,
      explicit,
      marked: explicit || before !== '',
      start: match.index,
      end: match.index + whole.length,
    })
  }
  return found
}

/** Um valor dito numa resposta: "40 mil", "R$ 40.000,00", "uns 900". */
export function moneyFromText(text: string): Cents | null {
  const prices = findPrices(plain(text))
  return (prices.find((p) => p.explicit) ?? prices[0])?.cents ?? null
}

/** O mês dito numa resposta: "julho", "em 6 meses", "ano que vem". */
export function monthFromText(text: string, today: LocalDate): YearMonth | null {
  return findTarget(plain(text), today)?.month ?? null
}

/** Número sem marca abaixo disto faz parte do nome ("iphone 15"). */
const NAME_NUMBER_MAX_CENTS = 10_000
/** Em veículo o número solto vai mais longe: "Biz 125", "CG 160". */
const VEHICLE_NAME_NUMBER_MAX_CENTS = 100_000
const isYearLike = (cents: Cents) => cents >= 198_000 && cents <= 203_900 && cents % 100 === 0

const OPENER =
  /^\s*(?:eu\s+)?(?:quero|queria|gostaria de|pretendo|preciso de|preciso|penso em|(?:to|tou|estou)\s+(?:pensando em|querendo|juntando\s+(?:dinheiro\s+)?(?:pra|para))|vou|sonho em|sonho com|meu sonho e|planejar|planeja|quero planejar)\s+/
const VERB =
  /^(?:comprar|ter|adquirir|fazer|planejar|(?:juntar|guardar|economizar)(?:\s+dinheiro)?\s+(?:pra|para)(?:\s+(?:comprar|fazer))?)(?:\s+|$)/
const BARE_SAVE = /^(?:juntar|guardar|economizar)\s+(?=r?\$?\s*\d)/
const SWAP = /^trocar\s+(?:de\s+|d[oa]\s+)?(?:(?:o|a|meu|minha)\s+)?/
const LEADING = /^(?:(?:um|uma|uns|umas|o|a|os|as|meu|minha|pra|para|de|em)\s+)+/
const TRAILING = /(?:\s+(?:de|do|da|por|no|na|em|com|pra|para|e|ate|a|o|um|uma|uns))+$/
/** "quero saber", "vou pagar": outra conversa. */
const OTHER_TALK =
  /^(?:saber|ver|perguntar|lancar|entender|que|mais|pagar|gastar|receber|transferir|mandar|enviar|dormir|comer|ajuda|cancelar|apagar|excluir|editar|mudar|dizer|falar)\b/
/** Verbo que exige compra depois, senão é conversa ("vou no mercado"). */
const WEAK_OPENER = /^\s*(?:eu\s+)?(?:vou|preciso)\s+/
const VAGUE =
  /^(?:algo|alguma coisa|uma coisa|umas coisas|coisa|coisas|isso|aquilo|negocio|um negocio)$/

/** Corta o mesmo trecho do texto original e do sem acento. */
interface Text {
  raw: string
  norm: string
}
const cut = (text: Text, start: number, end: number): Text => ({
  raw: `${text.raw.slice(0, start)} ${text.raw.slice(end)}`,
  norm: `${text.norm.slice(0, start)} ${text.norm.slice(end)}`,
})
const dropStart = (text: Text, pattern: RegExp): { text: Text; matched: boolean } => {
  const match = pattern.exec(text.norm)
  if (match === null || match[0] === '') return { text, matched: false }
  return {
    text: { raw: text.raw.slice(match[0].length), norm: text.norm.slice(match[0].length) },
    matched: true,
  }
}

function titleFrom(text: Text): string {
  // Junta os espaços dos dois lados igual, para os índices continuarem casados.
  let raw = text.raw.replace(/\s+/g, ' ').trim()
  let norm = plain(raw)
  for (;;) {
    const lead = LEADING.exec(norm)
    if (lead === null) break
    raw = raw.slice(lead[0].length)
    norm = norm.slice(lead[0].length)
  }
  const tail = TRAILING.exec(norm)
  if (tail !== null) raw = raw.slice(0, tail.index)
  raw = raw.replace(/[\s,.;:!?-]+$/u, '').replace(/^[\s,.;:!?-]+/u, '')
  if (VAGUE.test(plain(raw))) return ''
  return raw.slice(0, WISH_TITLE_MAX_LENGTH).trim()
}

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

/** "viajar pro Chile" → "viagem pro Chile"; "conhecer o Chile" → "viagem: Chile". */
function tripTitle(title: string): string {
  const norm = plain(title)
  if (norm === 'viajar') return 'viagem'
  if (norm.startsWith('viajar ')) return `viagem${title.slice(6)}`
  const known = /^conhecer\s+(?:(?:o|a|os|as)\s+)?/.exec(norm)
  return known === null ? title : `viagem: ${title.slice(known[0].length)}`
}

function vehicleDetails(norm: string, year: number | null, today: LocalDate): PlanDetails {
  const details: PlanDetails = {}
  if (year !== null) {
    details.modelYear = year
    if (year < Number(today.slice(0, 4)) - 1) details.condition = 'used'
  }
  if (/\b(?:usad[oa]|seminov[oa])\b/.test(norm)) details.condition = 'used'
  else if (/\b(?:0\s?km|zero|nov[oa])\b/.test(norm)) details.condition = 'new'
  return details
}

/**
 * Lê uma frase que abre um plano. null = é outra conversa, e quem chama segue
 * o caminho de sempre (lançamento, pergunta, "cabe no bolso?").
 */
export function parsePlanPhrase(input: string, today: LocalDate): PlanDraft | null {
  const raw = input.normalize('NFC').trim()
  const norm = plain(raw)
  // Caracteres que mudam de tamanho sem acento (raros) desalinham os índices.
  if (norm === '' || norm.length !== raw.length) return null
  if (/^\s*(?:quanto|quando|qual|quais|onde|como|por que|porque)\b/.test(norm)) return null
  let text: Text = { raw, norm }

  const weak = WEAK_OPENER.test(norm) && !/^\s*(?:eu\s+)?preciso de\b/.test(norm)
  const opened = dropStart(text, OPENER)
  text = opened.text
  if (OTHER_TALK.test(text.norm)) return null
  const save = dropStart(text, BARE_SAVE)
  text = save.text
  const verb = dropStart(text, VERB)
  text = verb.text
  const swap = dropStart(text, SWAP)
  text = swap.text
  if (OTHER_TALK.test(text.norm)) return null

  const hasOpener = opened.matched || verb.matched || swap.matched || save.matched
  const kindBefore = planKindOf(text.norm)
  if (weak && !verb.matched && !swap.matched && !save.matched) return null
  if (!hasOpener) {
    // Sem abertura, só vale o nome de uma compra grande e sem valor: "celular
    // 2400" é um lançamento.
    const first = planKindOf(text.norm.replace(LEADING, '').split(/\s+/)[0] ?? '')
    if (
      first === 'generic' ||
      /\d/.test(text.norm.replace(IN_MONTHS, ' ').replace(NAMED_MONTH, ' '))
    ) {
      return null
    }
  }

  const target = findTarget(text.norm, today)
  if (target !== null) text = cut(text, target.start, target.end)

  let priceCents: Cents | null = null
  let year: number | null = null
  const vehicle = kindBefore === 'car' || kindBefore === 'motorcycle'
  const parcels = INSTALLMENTS.exec(text.norm)
  if (parcels !== null) {
    const each = parcels[2] === undefined ? null : parseBRL(parcels[2])
    if (each !== null && Number.isSafeInteger(each * Number(parcels[1]))) {
      priceCents = each * Number(parcels[1])
    }
    text = cut(text, parcels.index, parcels.index + parcels[0].length)
  }
  const prices = findPrices(text.norm)
  if (vehicle) {
    const found = prices.find((p) => !p.explicit && isYearLike(p.cents))
    if (found !== undefined) year = found.cents / 100
  }
  const nameMax = vehicle ? VEHICLE_NAME_NUMBER_MAX_CENTS : NAME_NUMBER_MAX_CENTS
  const candidates = prices.filter((p) => !(vehicle && !p.explicit && isYearLike(p.cents)))
  const price =
    candidates.filter((p) => p.explicit).at(-1) ??
    candidates.filter((p) => p.marked).at(-1) ??
    candidates.filter((p) => p.cents >= nameMax).at(-1)
  if (price !== undefined) {
    priceCents ??= price.cents
    text = cut(text, price.start, price.end)
  }

  // "trocar meu celular pelo iphone 15": o plano é o iphone.
  if (swap.matched) {
    const wanted = /\b(?:pelo|pela|por um|por uma|pra um|pra uma|para um|para uma)\s+/.exec(
      text.norm,
    )
    if (wanted !== null)
      text = dropStart(cut(text, 0, wanted.index + wanted[0].length), /^\s+/).text
  }
  let title = titleFrom(text)
  const kind = title === '' ? kindBefore : planKindOf(title)
  if (kind === 'trip') title = tripTitle(title)
  return {
    title: capitalize(title),
    kind,
    priceCents,
    targetMonth: target?.month ?? null,
    replaces: swap.matched,
    details: kind === 'car' || kind === 'motorcycle' ? vehicleDetails(norm, year, today) : {},
  }
}

/** O que perguntar depois da frase, a obrigatória primeiro. */
export function draftQuestions(draft: PlanDraft): PlanQuestion[] {
  const rest = planQuestions({
    kind: draft.kind,
    price:
      draft.priceCents === null
        ? null
        : { cents: draft.priceCents, source: 'typed', asOf: '1970-01-01' },
    targetMonth: draft.targetMonth,
    tradeInCents: 0,
    details: draft.details,
    replaces: draft.replaces,
  })
  return draft.title === '' ? [WHAT_QUESTION, ...rest] : rest
}
