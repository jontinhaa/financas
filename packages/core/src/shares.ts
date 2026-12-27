/**
 * Porcentagem para mostrar (ADR 0055): arredondada uma vez, a partir dos centavos. Já
 * houve tela somando 102% por arredondar décimos que já estavam arredondados.
 */
import type { Cents } from './money.ts'

/** As partes em `scale` pedaços que somam exatamente `scale` (maiores restos). */
export function sharesOf(parts: readonly Cents[], totalCents: Cents, scale = 100): number[] {
  if (totalCents <= 0) return parts.map(() => 0)
  const exact = parts.map((cents) => (cents * scale) / totalCents)
  const shares = exact.map((value) => Math.floor(value))
  let left = scale - shares.reduce((acc, v) => acc + v, 0)
  const order = exact
    .map((value, index) => ({ index, rest: value - Math.floor(value) }))
    .sort((a, b) => b.rest - a.rest || a.index - b.index)
  for (const { index } of order) {
    if (left <= 0) break
    shares[index] = (shares[index] ?? 0) + 1
    left -= 1
  }
  return shares.map((v) => (v === 0 ? 0 : v))
}

/** Quanto de um alvo já foi: 100% só quando chegou mesmo, e nunca 0% com algo feito. */
export function progressPercent(doneCents: Cents, targetCents: Cents): number {
  if (targetCents <= 0) return 100
  if (doneCents <= 0) return 0
  const percent = Math.round((doneCents * 100) / targetCents)
  return doneCents < targetCents ? Math.min(Math.max(percent, 1), 99) : Math.max(percent, 100)
}
