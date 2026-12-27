/**
 * Entradas que se repetem todo mês (salário, bolsa, cliente fixo), achadas com
 * as mesmas regras das contas que voltam (ADR 0027), só que do lado de quem
 * recebe. Serve para saber quando entra o próximo dinheiro.
 */
import { detectSeries, type Series, type SeriesRow } from '../recurring/series.ts'
import type { LocalDate } from '../time.ts'

/** As séries mensais de entrada; `last.amountCents` vem positivo, como nas contas. */
export function detectIncomeSeries(rows: readonly SeriesRow[], today: LocalDate): Series[] {
  return detectSeries(
    rows
      .filter((r) => r.amountCents > 0 && !r.onCard)
      .map((r) => ({ ...r, amountCents: -r.amountCents })),
    today,
  ).filter((s) => s.cadence === 'monthly' && !s.isNew)
}
