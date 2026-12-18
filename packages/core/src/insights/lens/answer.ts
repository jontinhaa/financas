/**
 * A resposta da lupa (ADR 0037), venha da busca local ou da IA. Só traz ids do
 * catálogo: título, frase e link saem do catálogo, nunca de texto do modelo.
 *
 * settleLens é a trava contra alucinação depois do Zod: descarta id fora das
 * candidatas daquela pergunta e rebaixa a cobertura quando ela não combina com
 * o status da tela.
 */
import type { CatalogEntry } from '../catalog.ts'
import type { PeriodPreset } from '../period.ts'
import { normalizeLensText } from './normalize.ts'
import { exactLocalMatch, searchCatalog } from './search.ts'

export const LENS_COVERAGES = ['exact', 'partial', 'none'] as const
export type LensCoverage = (typeof LENS_COVERAGES)[number]

export const LENS_PERIODS = ['week', 'month', 'year', 'all'] as const
export type LensPeriod = (typeof LENS_PERIODS)[number] & PeriodPreset

/** Quantas telas parecidas mostrar além da principal. */
export const LENS_MAX_ALTERNATIVES = 3
/** Quantas candidatas vão para a IA. */
export const LENS_CANDIDATES = 12

export interface LensAnswer {
  match: string | null
  coverage: LensCoverage
  alternatives: string[]
  excluded: string | null
  period: LensPeriod | null
}

export const NO_LENS_ANSWER: LensAnswer = {
  match: null,
  coverage: 'none',
  alternatives: [],
  excluded: null,
  period: null,
}

/** O que a IA devolveu, depois do Zod e antes da trava. */
export interface RawLensAnswer {
  match: string | null
  coverage: LensCoverage
  alternatives: readonly string[]
  excluded: string | null
  period: LensPeriod | null
}

/**
 * Trava final, a mesma para a resposta da IA e a local:
 * - id fora de `candidates` é descartado (o modelo não inventa tela);
 * - match em tela excluída vira coverage "none" com o id em excluded;
 * - "exact" sem match, ou match nulo com outra cobertura, vira "none";
 * - "none" com match passa o match para as parecidas;
 * - tela "soon" nunca é "exact": vira "partial";
 * - excluded só fica se a tela for mesmo excluída;
 * - parecidas: sem repetir, sem o match, sem excluída, até 3;
 * - period só fica se o match tiver esse filtro.
 */
export function settleLens(
  raw: RawLensAnswer,
  candidates: readonly string[],
  catalog: readonly CatalogEntry[],
): LensAnswer {
  const allowed = new Set(candidates)
  const byId = new Map(catalog.map((entry) => [entry.id, entry]))
  const pick = (id: string | null): CatalogEntry | null =>
    id !== null && allowed.has(id) ? (byId.get(id) ?? null) : null

  let match = pick(raw.match)
  let coverage: LensCoverage = raw.coverage
  let excluded = pick(raw.excluded)
  if (excluded !== null && excluded.status !== 'excluded') excluded = null

  const alternatives: string[] = []
  const pushAlternative = (entry: CatalogEntry | null): void => {
    if (entry === null || entry.status === 'excluded') return
    if (alternatives.includes(entry.id)) return
    alternatives.push(entry.id)
  }

  if (match !== null && match.status === 'excluded') {
    excluded = match
    match = null
    coverage = 'none'
  }
  if (match === null) coverage = 'none'
  if (coverage === 'none' && match !== null) {
    pushAlternative(match)
    match = null
  }
  if (match !== null && match.status === 'soon' && coverage === 'exact') coverage = 'partial'

  for (const id of raw.alternatives) {
    const entry = pick(id)
    if (entry !== null && entry.id === match?.id) continue
    pushAlternative(entry)
  }

  const period =
    match !== null && raw.period !== null && match.periods.includes(raw.period) ? raw.period : null

  return {
    match: match?.id ?? null,
    coverage,
    alternatives: alternatives.slice(0, LENS_MAX_ALTERNATIVES),
    excluded: excluded?.id ?? null,
    period,
  }
}

/** Período dito na pergunta, do jeito que ele fala; null se não disse. */
export function periodFromQuestion(question: string): LensPeriod | null {
  const q = ` ${normalizeLensText(question)} `
  if (
    / (desde sempre|de todos os tempos|historico todo|tudo desde o comeco|todo o historico|desde o inicio) /.test(
      q,
    )
  )
    return 'all'
  if (
    / (essa|esta|nessa|nesta|dessa|desta|da|na) semana /.test(q) &&
    !/ dia da semana | semana passada /.test(q)
  )
    return 'week'
  if (/ (esse|este|nesse|neste|desse|deste|do|no) mes /.test(q) && !q.includes(' mes passado '))
    return 'month'
  if (
    / (esse|este|nesse|neste|desse|deste|do|no) ano | ano (todo|inteiro) | em 20\d\d /.test(q) &&
    !q.includes(' ano passado ')
  )
    return 'year'
  return null
}

/**
 * A resposta sem IA, para mostrar enquanto ele digita e quando a IA está
 * desligada, sem cota ou fora do ar. Só é "exact" quando a pergunta é um
 * exemplo do catálogo; fora isso, a primeira da busca vira "parcial".
 */
export function localLensAnswer(question: string, catalog: readonly CatalogEntry[]): LensAnswer {
  const hits = searchCatalog(question, catalog)
  const exact = exactLocalMatch(question, catalog)
  const ids = hits.map((entry) => entry.id)
  const period = periodFromQuestion(question)

  if (exact !== null) {
    return settleLens(
      {
        match: exact.id,
        coverage: 'exact',
        alternatives: ids.filter((id) => id !== exact.id),
        excluded: null,
        period,
      },
      [exact.id, ...ids],
      catalog,
    )
  }
  const top = hits[0]
  if (top === undefined) return NO_LENS_ANSWER
  return settleLens(
    {
      match: top.id,
      coverage: 'partial',
      alternatives: ids.slice(1),
      excluded: null,
      period,
    },
    ids,
    catalog,
  )
}

/** As candidatas da IA: as 12 primeiras da busca local. */
export function lensCandidates(question: string, catalog: readonly CatalogEntry[]): CatalogEntry[] {
  return searchCatalog(question, catalog, LENS_CANDIDATES)
}
