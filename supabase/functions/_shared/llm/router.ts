/**
 * Roteador de IA (ADR 0019), no espírito dos gateways como o OmniRoute, mas
 * enxuto e sem servidor próprio:
 *
 * - tenta os provedores na ordem de LLM_CHAIN;
 * - disjuntor por provedor: quem falha fica de fora por um tempo
 *   (429: o `retry-after`; 3 falhas seguidas: 2 min; chave ou modelo errado: 10 min);
 * - prazo total por pedido, dividido entre os provedores;
 * - a resposta só vale se passar pelo Zod da tarefa; senão, o próximo tenta;
 * - o texto sai mascarado (redactForAi) e nunca vai para o log.
 *
 * O estado do disjuntor fica na memória da instância da função: some quando
 * ela esfria, o que basta para não martelar um provedor fora do ar.
 */
import type { AiTaskDefinition } from '../../../../packages/core/src/assistant/aiTasks.ts'
import { redactForAi } from '../../../../packages/core/src/assistant/redact.ts'
import type { ProviderConfig } from './config.ts'
import { callChat, type FailureKind } from './openaiCompatible.ts'

export type LlmResult<T> =
  { ok: true; value: T; provider: string } | { ok: false; reason: 'disabled' | 'exhausted' }

export interface LlmRouter {
  readonly enabled: boolean
  /** `deadlineMs`: prazo total, somando todos os provedores tentados. */
  run<T>(task: AiTaskDefinition<T>, text: string, deadlineMs: number): Promise<LlmResult<T>>
}

export interface LlmRouterDeps {
  providers: readonly ProviderConfig[]
  fetch?: typeof fetch
  now?: () => number
  log: (message: string) => void
}

/** Falhas seguidas de indisponibilidade que abrem o disjuntor. */
export const FAILURES_TO_OPEN = 3
export const UNAVAILABLE_COOLDOWN_MS = 2 * 60_000
export const CONFIG_COOLDOWN_MS = 10 * 60_000
export const DEFAULT_RATE_LIMIT_COOLDOWN_MS = 60_000
/** Com menos que isso de prazo, nem tenta o próximo. */
const MIN_ATTEMPT_MS = 1000

interface Health {
  failures: number
  openUntil: number
}

export function createLlmRouter(deps: LlmRouterDeps): LlmRouter {
  const doFetch = deps.fetch ?? fetch
  const now = deps.now ?? Date.now
  const health = new Map<string, Health>(
    deps.providers.map((p) => [p.name, { failures: 0, openUntil: 0 }]),
  )

  function trip(name: string, kind: FailureKind, retryAfterMs: number | null) {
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
  }

  return {
    enabled: deps.providers.length > 0,
    async run(task, text, deadlineMs) {
      if (deps.providers.length === 0) return { ok: false, reason: 'disabled' }
      const deadline = now() + deadlineMs
      const user = redactForAi(text)
      for (const provider of deps.providers) {
        const h = health.get(provider.name)
        const start = now()
        if (h !== undefined && h.openUntil > start) continue
        const left = deadline - start
        if (left < MIN_ATTEMPT_MS) break
        const outcome = await callChat(
          provider,
          { name: task.name, system: task.system, user, jsonSchema: task.jsonSchema },
          {
            fetch: doFetch,
            signal: AbortSignal.timeout(Math.min(provider.timeoutMs, left)),
            nowMs: start,
          },
        )
        const ms = String(now() - start)
        if (outcome.ok) {
          const parsed = task.schema.safeParse(outcome.json)
          if (parsed.success) {
            if (h !== undefined) h.failures = 0
            deps.log(`llm: ${provider.name} ok em ${ms}ms`)
            return { ok: true, value: parsed.data, provider: provider.name }
          }
          deps.log(`llm: ${provider.name} bad_output (fora do formato) em ${ms}ms`)
          continue
        }
        const status = outcome.status === null ? 'sem status' : String(outcome.status)
        const hint =
          outcome.kind === 'auth'
            ? ' (confira a chave)'
            : outcome.kind === 'bad_request'
              ? ' (confira o modelo)'
              : ''
        deps.log(`llm: ${provider.name} ${outcome.kind} ${status} em ${ms}ms${hint}`)
        trip(provider.name, outcome.kind, outcome.retryAfterMs)
      }
      return { ok: false, reason: 'exhausted' }
    },
  }
}
