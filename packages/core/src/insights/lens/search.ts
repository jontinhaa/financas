/**
 * Busca lexical da lupa (ADR 0037). Roda no app a cada tecla e na função
 * assistant antes da IA, sobre o catálogo (insights/catalog.ts), sem rede.
 *
 * - BM25F: BM25 com os campos pesados (título 3, exemplos 2, palavras-chave 2,
 *   frase 1), k1 = 1,2 e b = 0,75.
 * - Sinônimos do jeito que ele fala entram com peso menor (synonyms.ts).
 * - Palavra desconhecida é trocada pela mais perto (fuzzy.ts).
 * - Uma segunda lista, por trigramas da frase inteira contra cada exemplo,
 *   pega o jeito de perguntar quando as palavras soltas não bastam; as duas
 *   listas se juntam por RRF, como no JusBot.
 */
import type { CatalogEntry } from '../catalog.ts'
import { closestWord, trigrams } from './fuzzy.ts'
import { lensStem, lensWords, normalizeLensText } from './normalize.ts'
import { rrf } from './rrf.ts'
import { SYNONYM_KEYS, SYNONYM_WEIGHT, synonymsOf } from './synonyms.ts'

const K1 = 1.2
const B = 0.75
/** Peso de uma palavra trocada por erro de digitação, vezes a confiança. */
const FUZZY_WEIGHT = 0.9

const FIELDS = ['title', 'examples', 'keywords', 'summary'] as const
type Field = (typeof FIELDS)[number]
export const FIELD_WEIGHTS: Readonly<Record<Field, number>> = {
  title: 3,
  examples: 2,
  keywords: 2,
  summary: 1,
}

interface DocField {
  tf: Map<string, number>
  length: number
}

interface Doc {
  entry: CatalogEntry
  fields: Record<Field, DocField>
  /** Trigramas de letras de cada exemplo e do título, já normalizados. */
  phrases: Set<string>[]
}

interface Index {
  docs: Doc[]
  avgLength: Record<Field, number>
  df: Map<string, number>
  /** Palavras de superfície conhecidas: do catálogo e do dicionário. */
  surface: Set<string>
}

function fieldText(entry: CatalogEntry, field: Field): string {
  switch (field) {
    case 'title':
      return entry.title
    case 'examples':
      return entry.examples.join(' ')
    case 'keywords':
      return entry.keywords.join(' ')
    case 'summary':
      return entry.summary
  }
}

function toField(text: string): DocField {
  const tf = new Map<string, number>()
  const list = lensWords(text).map(lensStem)
  for (const s of list) tf.set(s, (tf.get(s) ?? 0) + 1)
  return { tf, length: list.length }
}

/** Trigramas da frase sem stopwords, com as palavras radicalizadas. */
function phraseGrams(text: string): Set<string> {
  return trigrams(lensWords(text).map(lensStem).join(' '))
}

const indexes = new WeakMap<readonly CatalogEntry[], Index>()

function buildIndex(catalog: readonly CatalogEntry[]): Index {
  const cached = indexes.get(catalog)
  if (cached !== undefined) return cached

  const docs: Doc[] = catalog.map((entry) => ({
    entry,
    fields: {
      title: toField(fieldText(entry, 'title')),
      examples: toField(fieldText(entry, 'examples')),
      keywords: toField(fieldText(entry, 'keywords')),
      summary: toField(fieldText(entry, 'summary')),
    },
    phrases: [entry.title, ...entry.examples].map(phraseGrams),
  }))

  const avgLength = { title: 0, examples: 0, keywords: 0, summary: 0 }
  const df = new Map<string, number>()
  const surface = new Set<string>()
  for (const doc of docs) {
    const seen = new Set<string>()
    for (const field of FIELDS) {
      avgLength[field] += doc.fields[field].length / Math.max(docs.length, 1)
      for (const s of doc.fields[field].tf.keys()) seen.add(s)
      for (const w of lensWords(fieldText(doc.entry, field))) surface.add(w)
    }
    for (const s of seen) df.set(s, (df.get(s) ?? 0) + 1)
  }

  const index: Index = { docs, avgLength, df, surface }
  indexes.set(catalog, index)
  return index
}

/** As raízes da pergunta, cada uma com o seu peso (1 = escrita por ele). */
export function queryTerms(
  question: string,
  catalog: readonly CatalogEntry[],
): Map<string, number> {
  const index = buildIndex(catalog)
  const terms = new Map<string, number>()
  const add = (s: string, weight: number): void => {
    if ((terms.get(s) ?? 0) < weight) terms.set(s, weight)
  }
  const expand = (word: string, weight: number): void => {
    add(lensStem(word), weight)
    for (const syn of synonymsOf(word)) add(lensStem(syn), weight * SYNONYM_WEIGHT)
  }

  for (const word of lensWords(question)) {
    const known =
      index.surface.has(word) || synonymsOf(word).length > 0 || index.df.has(lensStem(word))
    if (known) {
      expand(word, 1)
      continue
    }
    const fix = closestWord(word, knownSurface(index))
    if (fix === null) {
      add(lensStem(word), 1)
      continue
    }
    expand(fix.word, FUZZY_WEIGHT * fix.confidence)
  }
  return terms
}

const vocabularies = new WeakMap<Index, string[]>()

/** Vocabulário para corrigir digitação: catálogo e chaves do dicionário. */
function knownSurface(index: Index): string[] {
  const cached = vocabularies.get(index)
  if (cached !== undefined) return cached
  const list = [...new Set([...index.surface, ...SYNONYM_KEYS])]
  vocabularies.set(index, list)
  return list
}

function bm25(index: Index, terms: Map<string, number>): Map<string, number> {
  const n = index.docs.length
  const scores = new Map<string, number>()
  for (const doc of index.docs) {
    let score = 0
    for (const [term, weight] of terms) {
      const df = index.df.get(term) ?? 0
      if (df === 0) continue
      let tf = 0
      for (const field of FIELDS) {
        const f = doc.fields[field]
        const count = f.tf.get(term) ?? 0
        if (count === 0) continue
        const norm = 1 - B + (B * f.length) / Math.max(index.avgLength[field], 1)
        tf += (FIELD_WEIGHTS[field] * count) / norm
      }
      if (tf === 0) continue
      const idf = Math.log(1 + (n - df + 0.5) / (df + 0.5))
      score += weight * idf * ((tf * (K1 + 1)) / (tf + K1))
    }
    if (score > 0) scores.set(doc.entry.id, score)
  }
  return scores
}

/** Semelhança de Dice entre os trigramas da pergunta e o melhor exemplo. */
function phraseScores(index: Index, question: string): Map<string, number> {
  const q = phraseGrams(question)
  const scores = new Map<string, number>()
  if (q.size === 0) return scores
  for (const doc of index.docs) {
    let best = 0
    for (const p of doc.phrases) {
      let shared = 0
      for (const g of q) if (p.has(g)) shared += 1
      const dice = (2 * shared) / (q.size + p.size)
      if (dice > best) best = dice
    }
    if (best >= PHRASE_MIN) scores.set(doc.entry.id, best)
  }
  return scores
}

/** Abaixo disso a frase não lembra nenhum exemplo e não entra na fusão. */
const PHRASE_MIN = 0.25

function ranked(scores: Map<string, number>): string[] {
  return [...scores.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([id]) => id)
}

/**
 * O catálogo ordenado do mais ao menos provável para a pergunta. Só entram as
 * telas que tiveram alguma palavra em comum ou uma frase parecida; a lista
 * pode vir vazia. `limit` corta o fim (a função usa 12).
 */
export function searchCatalog(
  question: string,
  catalog: readonly CatalogEntry[],
  limit = Number.POSITIVE_INFINITY,
): CatalogEntry[] {
  const index = buildIndex(catalog)
  const lexical = ranked(bm25(index, queryTerms(question, catalog)))
  const phrase = ranked(phraseScores(index, question))
  const byId = new Map(catalog.map((e) => [e.id, e]))
  return rrf([lexical, phrase])
    .slice(0, limit)
    .flatMap((id) => {
      const entry = byId.get(id)
      return entry === undefined ? [] : [entry]
    })
}

/**
 * A entrada cujo exemplo é a própria pergunta, depois de normalizada
 * (minúsculas, sem acento, sem pontuação). É o único "exato" sem IA.
 */
export function exactLocalMatch(
  question: string,
  catalog: readonly CatalogEntry[],
): CatalogEntry | null {
  const q = normalizeLensText(question)
  if (q === '') return null
  for (const entry of catalog) {
    if (entry.examples.some((example) => normalizeLensText(example) === q)) return entry
  }
  return null
}
