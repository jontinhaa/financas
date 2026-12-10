/**
 * Ponto de entrada da IA nas funções (ADR 0019). Um roteador por instância da
 * função, para o disjuntor valer entre pedidos enquanto ela está quente.
 */
import { parseLlmChain } from './config.ts'
import { createLlmRouter, type LlmRouter } from './router.ts'

export type { LlmResult, LlmRouter } from './router.ts'

export function llmRouterFromEnv(log: (message: string) => void): LlmRouter {
  const providers = parseLlmChain((name) => Deno.env.get(name), log)
  return createLlmRouter({ providers, log })
}

/** Roteador desligado: o app segue só com o parser local. */
export const DISABLED_LLM: LlmRouter = createLlmRouter({ providers: [], log: () => {} })
