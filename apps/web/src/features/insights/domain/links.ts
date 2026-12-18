/**
 * Links diretos dos painéis, da retrospectiva e das telas que já existem
 * (plano dos painéis, seção 1.4). A lupa, a própria página e o Financin no
 * futuro montam o link só por aqui.
 *
 * - Painéis: /paineis?g=<id>&periodo=<semana|mes|ano|tudo>
 * - Retrospectiva: /retrospectiva?tela=<id>&de=AAAA-MM-DD&ate=AAAA-MM-DD
 * - Telas antigas: o caminho que já existe.
 */
import { isLocalDate, type CatalogEntry, type LocalDate, type PeriodPreset } from '@financas/core'

import { PATHS } from '../../auth/domain/authStep.ts'

export interface InsightLinkParams {
  periodo?: PeriodPreset
  de?: LocalDate
  ate?: LocalDate
}

/** Como cada período aparece na URL dos painéis. */
const PERIOD_PARAM = {
  week: 'semana',
  month: 'mes',
  year: 'ano',
  all: 'tudo',
} as const satisfies Record<Exclude<PeriodPreset, 'custom'>, string>

export type PeriodParam = (typeof PERIOD_PARAM)[keyof typeof PERIOD_PARAM]

/** O período lido do `?periodo=` dos painéis; null se não for um dos quatro. */
export function presetFromParam(param: string | null): Exclude<PeriodPreset, 'custom'> | null {
  for (const [preset, value] of Object.entries(PERIOD_PARAM)) {
    if (value === param) return preset as Exclude<PeriodPreset, 'custom'>
  }
  return null
}

export function hrefForInsight(entry: CatalogEntry, params: InsightLinkParams = {}): string {
  const { place } = entry
  if (place.screen === 'existing') return place.path

  const query = new URLSearchParams()
  if (place.screen === 'panels') {
    query.set('g', place.anchor)
    const { periodo } = params
    if (periodo !== undefined && periodo !== 'custom' && entry.periods.includes(periodo)) {
      query.set('periodo', PERIOD_PARAM[periodo])
    }
    return `${PATHS.panels}?${query.toString()}`
  }

  query.set('tela', place.anchor)
  const { de, ate } = params
  if (de !== undefined && ate !== undefined && isLocalDate(de) && isLocalDate(ate) && de <= ate) {
    query.set('de', de)
    query.set('ate', ate)
  }
  return `${PATHS.wrapped}?${query.toString()}`
}
