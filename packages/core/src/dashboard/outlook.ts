/**
 * O que a linha de ritmo diz em números: quanto o mês está acima ou abaixo do
 * normal neste dia e em quanto deve fechar. É a única previsão de gasto do mês
 * (ADR 0053): o Início, os painéis e o site leem daqui.
 */
import { sumCents, type Cents } from '../money.ts'
import type { PacePoint } from './pace.ts'

export interface MonthOutlook {
  /** Último dia com gasto conhecido (hoje, no mês corrente). 0 = o mês não começou. */
  day: number
  spentCents: Cents
  /** Gasto até aqui menos a média do mesmo dia; null sem histórico. */
  diffCents: Cents | null
  /** O que já saiu mais as três parcelas de `rest`. null sem histórico. */
  projectedCents: Cents | null
  /** O que ainda deve sair até o fim do mês, cada parcela uma vez só (ADR 0055). */
  rest: MonthRest
  /** Média do mês inteiro; null sem histórico. */
  averageCents: Cents | null
}

export interface MonthRest {
  /** Já lançado para depois de hoje (parcela, conta marcada). */
  scheduledCents: Cents
  /** Contas conhecidas em aberto, as atrasadas incluídas. */
  openCents: Cents
  /** O gasto que varia: o que os outros meses gastaram do dia seguinte ao fim. */
  rhythmCents: Cents
}

export const restTotal = (rest: MonthRest): Cents =>
  sumCents([rest.scheduledCents, rest.openCents, rest.rhythmCents])

export function monthOutlook(pace: readonly PacePoint[]): MonthOutlook {
  const current = pace.findLast((p) => p.currentCents !== null)
  const spentCents = current?.currentCents ?? 0
  const averageNow = current === undefined ? 0 : current.averageCents
  const averageCents = pace.at(-1)?.averageCents ?? null
  const known = averageNow !== null && averageCents !== null
  const rest = restUntil(pace.at(-1), spentCents, current?.rhythmCents ?? 0)
  return {
    day: current?.day ?? 0,
    spentCents,
    diffCents: known ? sumCents([spentCents, -averageNow]) : null,
    projectedCents: known ? sumCents([spentCents, restTotal(rest)]) : null,
    rest,
    averageCents,
  }
}

/** O que ainda deve sair de hoje até este dia. Estorno marcado ou de costume não abate nada. */
function restUntil(point: PacePoint | undefined, spentCents: Cents, rhythmNow: Cents): MonthRest {
  if (point === undefined) return { scheduledCents: 0, openCents: 0, rhythmCents: 0 }
  return {
    scheduledCents: Math.max(sumCents([point.knownCents, -spentCents]), 0),
    openCents: point.openCents,
    rhythmCents: Math.max(sumCents([point.rhythmCents ?? rhythmNow, -rhythmNow]), 0),
  }
}

/** Pontos da continuação da linha: de hoje até o fim do mês, no ritmo dos outros meses. */
export function projectedPace(pace: readonly PacePoint[]): { day: number; cents: Cents }[] {
  const outlook = monthOutlook(pace)
  if (outlook.projectedCents === null || outlook.day === 0) return []
  const base = pace[outlook.day - 1]?.rhythmCents ?? 0
  return pace.slice(outlook.day - 1).map((p) => ({
    day: p.day,
    cents: sumCents([outlook.spentCents, restTotal(restUntil(p, outlook.spentCents, base))]),
  }))
}
