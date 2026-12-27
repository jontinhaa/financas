/** Os "não é" da baixa sugerida, só neste aparelho e só ids (ADR 0028). */
import { prefs } from '../../lib/deviceStorage.ts'

const NAME = 'baixas-recusadas'
const MAX_PAIRS = 200

export function readDismissed(): ReadonlySet<string> {
  return new Set((prefs.get(NAME) ?? '').split(',').filter((pair) => pair !== ''))
}

export function dismiss(pairs: readonly string[]): ReadonlySet<string> {
  const next = [...readDismissed(), ...pairs].slice(-MAX_PAIRS)
  prefs.set(NAME, next.join(','))
  return new Set(next)
}
