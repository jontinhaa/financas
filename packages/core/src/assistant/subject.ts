/**
 * Resolvedor de assunto (ADR 0023). A pessoa pergunta por "mercado", "a minha
 * namorada", "uber" ou pelo nome de quem recebeu um Pix. Aqui, no aparelho,
 * esse termo vira o que o app conhece: uma categoria, uma tag, uma conta ou
 * um texto que aparece nas descrições dos lançamentos.
 *
 * Nada daqui vai para a IA (regra 5 do AGENTS.md): a IA, quando entra, só
 * devolve o termo como a pessoa escreveu; quem procura nos dados é este
 * arquivo.
 */
import type { DashboardRow } from '../dashboard/flows.ts'
import { normalizeText } from '../import/normalize.ts'
import type { TransactionKind } from '../ledger/kinds.ts'

export interface AnswerCategory {
  id: string
  name: string
  kind: TransactionKind
  parentId: string | null
  archivedAt: string | null
}

export interface NamedItem {
  id: string
  name: string
}

/** Sobre o que é a pergunta, já resolvido. */
export type Subject =
  | { kind: 'category'; id: string }
  | { kind: 'tag'; id: string }
  | { kind: 'account'; id: string }
  /** Um trecho que aparece na descrição dos lançamentos ("bia souza", "ifood"). */
  | { kind: 'text'; text: string }

export interface SubjectSources {
  categories: readonly AnswerCategory[]
  tags?: readonly NamedItem[]
  accounts?: readonly NamedItem[]
  /** Os lançamentos onde procurar o texto; sem `description`, a busca por texto não acha nada. */
  transactions?: readonly DashboardRow[]
}

export type SubjectFind =
  | { kind: 'match'; subject: Subject }
  /** Mais de um encaixa: a pessoa escolhe. Já em ordem, no máximo `MAX_CANDIDATES`. */
  | { kind: 'candidates'; subjects: Subject[] }
  | { kind: 'none' }

export const MAX_CANDIDATES = 4

/** Palavras que não fazem parte do nome: "a minha namorada" é "namorada". */
const FILLERS = new Set([
  'o',
  'a',
  'os',
  'as',
  'um',
  'uma',
  'meu',
  'minha',
  'meus',
  'minhas',
  'seu',
  'sua',
  'nosso',
  'nossa',
  'com',
  'no',
  'na',
  'nos',
  'nas',
  'de',
  'do',
  'da',
  'dos',
  'das',
  'em',
  'pra',
  'para',
])

/**
 * Sinônimos genéricos para achar a categoria pelo jeito comum de falar. Só
 * palavras do dia a dia, nunca nada pessoal. Chave e valores já normalizados
 * e no singular: o valor é um trecho do nome da categoria.
 */
const SYNONYMS: Record<string, readonly string[]> = {
  comida: ['alimentacao', 'mercado', 'restaurante', 'delivery'],
  rango: ['alimentacao', 'restaurante', 'delivery'],
  lanche: ['lanche', 'alimentacao', 'restaurante', 'delivery'],
  ifood: ['delivery', 'ifood'],
  supermercado: ['mercado'],
  feira: ['mercado', 'feira'],
  uber: ['transporte', 'uber', 'aplicativo'],
  '99': ['transporte'],
  taxi: ['transporte'],
  onibu: ['transporte'],
  gasolina: ['combustivel', 'gasolina', 'transporte', 'carro'],
  combustivel: ['combustivel', 'gasolina', 'transporte', 'carro'],
  remedio: ['farmacia', 'saude'],
  medico: ['saude', 'medico'],
  aluguel: ['aluguel', 'moradia', 'casa'],
  luz: ['luz', 'energia'],
  energia: ['energia', 'luz'],
  agua: ['agua'],
  internet: ['internet'],
  celular: ['celular', 'telefone'],
  netflix: ['assinatura', 'streaming'],
  spotify: ['assinatura', 'streaming'],
  academia: ['academia', 'esporte'],
  roupa: ['roupa', 'vestuario'],
  escola: ['educacao', 'escola'],
  faculdade: ['educacao', 'faculdade'],
  curso: ['educacao', 'curso'],
  pet: ['pet', 'animal'],
  cachorro: ['pet', 'animal'],
  gato: ['pet', 'animal'],
  viagem: ['viagem'],
  role: ['lazer'],
  balada: ['lazer'],
  cinema: ['lazer'],
}

/** Plural simples: "mercados" acha "Mercado". */
export const singular = (word: string) =>
  word.length > 3 && word.endsWith('s') ? word.slice(0, -1) : word

/** O nome como chave de comparação: sem acento, minúsculo e no singular. */
export const keyOf = (text: string) => normalizeText(text).split(' ').map(singular).join(' ')

/** As palavras que importam do termo, ainda no plural (a descrição usa como veio). */
function meaningfulWords(hint: string): string[] {
  return normalizeText(hint)
    .split(' ')
    .filter((w) => w !== '' && !FILLERS.has(w))
}

/** Distância de edição, com limite: para cedo quando passa de `max`. */
function withinEdits(a: string, b: string, max: number): boolean {
  if (Math.abs(a.length - b.length) > max) return false
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const current = [i]
    let best = i
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      const value = Math.min(
        (previous[j] ?? 0) + 1,
        (current[j - 1] ?? 0) + 1,
        (previous[j - 1] ?? 0) + cost,
      )
      current.push(value)
      best = Math.min(best, value)
    }
    if (best > max) return false
    previous = current
  }
  return (previous[b.length] ?? max + 1) <= max
}

/** Erro de digitação aceito: 1 letra em palavras de 5 a 7, 2 a partir de 8. */
function typoMatch(key: string, name: string): boolean {
  const shortest = Math.min(key.length, name.length)
  if (shortest < 5) return false
  return withinEdits(key, name, shortest >= 8 ? 2 : 1)
}

const unique = (subjects: readonly Subject[]): Subject[] => {
  const seen = new Set<string>()
  return subjects.filter((s) => {
    const id = s.kind === 'text' ? `text:${s.text}` : `${s.kind}:${s.id}`
    if (seen.has(id)) return false
    seen.add(id)
    return true
  })
}

const settle = (subjects: readonly Subject[]): SubjectFind | null => {
  const list = unique(subjects)
  const [first] = list
  if (first === undefined) return null
  if (list.length === 1) return { kind: 'match', subject: first }
  return { kind: 'candidates', subjects: list.slice(0, MAX_CANDIDATES) }
}

/** Texto onde procurar: a descrição e a do extrato, normalizadas. */
const searchableText = (row: DashboardRow) =>
  ` ${normalizeText(`${row.description ?? ''} ${row.bankDescription ?? ''}`)} `

/**
 * Os lançamentos de gasto cuja descrição tem todas as palavras do termo, cada
 * uma no começo de uma palavra ("bia" acha "Pix enviado Bia Souza").
 */
export function rowsMatchingText(rows: readonly DashboardRow[], text: string): DashboardRow[] {
  const words = meaningfulWords(text)
  if (words.join('').length < 3) return []
  return rows.filter((row) => {
    if (row.transferId !== null || row.amountCents >= 0) return false
    const haystack = searchableText(row)
    return words.every((w) => haystack.includes(` ${w}`))
  })
}

/**
 * Acha o assunto, do mais certo para o menos certo:
 * 1. nome igual de categoria, tag ou conta;
 * 2. nome de categoria ou tag que contém o termo (ou é contido nele);
 * 3. sinônimo comum ("comida" acha "Alimentação");
 * 4. erro de digitação pequeno ("mercdo" acha "Mercado");
 * 5. texto nas descrições dos lançamentos (nome de pessoa, de loja).
 *
 * Só categorias de gasto. Arquivada, só pelo nome igual.
 */
export function resolveSubject(hint: string, sources: SubjectSources): SubjectFind {
  const words = meaningfulWords(hint)
  // O nome inteiro primeiro; sem nada, o começo dele ("bia souza semana" → "bia souza").
  for (let n = words.length; n >= 1; n--) {
    const found = resolveWords(words.slice(0, n), sources)
    if (found.kind !== 'none') return found
  }
  return { kind: 'none' }
}

function resolveWords(words: readonly string[], sources: SubjectSources): SubjectFind {
  const key = words.map(singular).join(' ')
  if (key.length < 2) return { kind: 'none' }

  const categories = sources.categories.filter((c) => c.archivedAt === null && c.kind === 'expense')
  const tags = sources.tags ?? []
  const accounts = sources.accounts ?? []
  const asCategory = (c: AnswerCategory): Subject => ({ kind: 'category', id: c.id })
  const asTag = (t: NamedItem): Subject => ({ kind: 'tag', id: t.id })

  // 1. Nome igual.
  const exact = settle([
    ...categories.filter((c) => keyOf(c.name) === key).map(asCategory),
    ...tags.filter((t) => keyOf(t.name) === key).map(asTag),
    ...accounts
      .filter((a) => keyOf(a.name) === key)
      .map((a): Subject => ({ kind: 'account', id: a.id })),
  ])
  if (exact !== null) return exact

  // Categoria arquivada ainda tem história: chamada pelo nome, ela responde.
  const archived = settle(
    sources.categories
      .filter((c) => c.archivedAt !== null && c.kind === 'expense' && keyOf(c.name) === key)
      .map(asCategory),
  )
  if (archived !== null) return archived

  // 2. Nome que contém o termo, ou termo que contém o nome.
  const contains = (name: string) => {
    const k = keyOf(name)
    return key.length >= 3 && k.length >= 3 && (k.includes(key) || key.includes(k))
  }
  const partial = settle([
    ...categories.filter((c) => contains(c.name)).map(asCategory),
    ...tags.filter((t) => contains(t.name)).map(asTag),
  ])
  if (partial !== null) return partial

  // 3. Sinônimo comum, palavra por palavra.
  const targets = words.map(singular).flatMap((w) => SYNONYMS[w] ?? [])
  if (targets.length > 0) {
    const bySynonym = settle(
      targets.flatMap((target) =>
        categories.filter((c) => keyOf(c.name).includes(target)).map(asCategory),
      ),
    )
    if (bySynonym !== null) return bySynonym
  }

  // 4. Erro de digitação.
  const typo = settle([
    ...categories.filter((c) => typoMatch(key, keyOf(c.name))).map(asCategory),
    ...tags.filter((t) => typoMatch(key, keyOf(t.name))).map(asTag),
  ])
  if (typo !== null) return typo

  // 5. Texto nas descrições.
  const text = words.join(' ')
  if (rowsMatchingText(sources.transactions ?? [], text).length > 0) {
    return { kind: 'match', subject: { kind: 'text', text } }
  }
  return { kind: 'none' }
}

/** "Lazer › Namorada" para subcategoria. */
export function categoryPath(id: string, categories: readonly AnswerCategory[]): string {
  const byId = new Map(categories.map((c) => [c.id, c]))
  const category = byId.get(id)
  if (category === undefined) return 'categoria apagada'
  const parent = category.parentId === null ? undefined : byId.get(category.parentId)
  return parent === undefined ? category.name : `${parent.name} › ${category.name}`
}
