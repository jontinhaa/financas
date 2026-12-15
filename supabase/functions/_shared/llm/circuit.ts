/**
 * Disjuntor por provedor (ADR 0019), usado pelo roteador de IA e pela
 * transcrição de áudio (fatia 13). Quem falha fica de fora por um tempo:
 * 429 espera o `retry-after`; chave ou modelo errado, 10 min; 3 falhas
 * seguidas de indisponibilidade, 2 min. O estado fica na memória da instância.
 */
import type { FailureKind } from './openaiCompatible.ts'

/** Falhas seguidas de indisponibilidade que abrem o disjuntor. */
export const FAILURES_TO_OPEN = 3
export const UNAVAILABLE_COOLDOWN_MS = 2 * 60_000
export const CONFIG_COOLDOWN_MS = 10 * 60_000
export const DEFAULT_RATE_LIMIT_COOLDOWN_MS = 60_000

interface Health {
  failures: number
  openUntil: number
}

export interface Circuit {
  /** O provedor está pausado agora. */
  isOpen(name: string): boolean
  /** Deu certo: zera as falhas seguidas. */
  succeed(name: string): void
  trip(name: string, kind: FailureKind, retryAfterMs: number | null): void
}

export function createCircuit(names: readonly string[], now: () => number): Circuit {
  const health = new Map<string, Health>(names.map((n) => [n, { failures: 0, openUntil: 0 }]))
  return {
    isOpen(name) {
      const h = health.get(name)
      return h !== undefined && h.openUntil > now()
    },
    succeed(name) {
      const h = health.get(name)
      if (h !== undefined) h.failures = 0
    },
    trip(name, kind, retryAfterMs) {
      const h = health.get(name)
      if (h === undefined) return
      const at = now()
      if (kind === 'rate_limited') {
        h.openUntil = at + (retryAfterMs ?? DEFAULT_RATE_LIMIT_COOLDOWN_MS)
      } else if (kind === 'auth' || kind === 'bad_request') {
        h.openUntil = at + CONFIG_COOLDOWN_MS
      } else if (kind === 'unavailable') {
        h.failures += 1
        if (h.failures >= FAILURES_TO_OPEN) {
          h.openUntil = at + UNAVAILABLE_COOLDOWN_MS
          h.failures = 0
        }
      }
    },
  }
}
