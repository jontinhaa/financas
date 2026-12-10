/**
 * Assistente do app (ADR 0019): traduz o texto que o parser local não
 * entendeu. Só traduz, não calcula nem grava nada.
 *
 * O app manda `{ task, text }`. A função confere a sessão (aal2), pergunta ao
 * banco se a pessoa ligou a IA e se ainda tem cota no dia, e passa o texto
 * pelo roteador (mascarado lá dentro). Devolve só a leitura validada pelo Zod
 * da tarefa. O cálculo e a gravação ficam no app, com o core e a RLS.
 *
 * Nenhum dado do banco vai para a IA: a função nem lê dados financeiros.
 */
import { z } from 'zod'

import { PHRASE_MAX_LENGTH } from '../../../packages/core/src/phrase/entryPhrase.ts'
import { AI_TASK_DEFINITIONS, AI_TASKS } from '../../../packages/core/src/assistant/aiTasks.ts'
import { bearerToken, type Claims } from '../_shared/auth.ts'
import { corsHeaders, errorResponse, jsonResponse, readJson } from '../_shared/http.ts'
import type { LlmRouter } from '../_shared/llm/index.ts'

export type AiGate = 'ok' | 'off' | 'rate_limited'

export interface AssistantDeps {
  allowedOrigins: readonly string[]
  verifyToken(token: string): Promise<Claims | null>
  /** Consentimento + limite do dia, conferidos pelo banco com o token da pessoa. */
  aiAllowed(token: string): Promise<AiGate>
  llm: LlmRouter
  log: (message: string) => void
}

/** Prazo total da IA por pedido, somando os provedores tentados. */
export const APP_DEADLINE_MS = 15_000

const bodySchema = z.strictObject({
  task: z.enum(AI_TASKS),
  text: z.string().trim().min(1).max(PHRASE_MAX_LENGTH),
})

export function createAssistantHandler(deps: AssistantDeps) {
  return async (req: Request): Promise<Response> => {
    const cors = corsHeaders(req.headers.get('Origin'), deps.allowedOrigins)
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors })
    if (req.method !== 'POST') return errorResponse('method_not_allowed', cors)

    try {
      const token = bearerToken(req)
      const claims = token === null ? null : await deps.verifyToken(token)
      if (token === null || claims === null) return errorResponse('unauthorized', cors)
      if (claims.aal !== 'aal2') return errorResponse('mfa_required', cors)

      const body = bodySchema.safeParse(await readJson(req, 2048))
      if (!body.success) return errorResponse('invalid_input', cors)

      // Sem provedor configurado, nem gasta a cota do dia.
      if (!deps.llm.enabled) return errorResponse('ai_unavailable', cors)

      const gate = await deps.aiAllowed(token)
      if (gate === 'off') return errorResponse('ai_off', cors)
      if (gate === 'rate_limited') return errorResponse('rate_limited', cors)

      const { task, text } = body.data
      const result =
        task === 'entry'
          ? await deps.llm.run(AI_TASK_DEFINITIONS.entry, text, APP_DEADLINE_MS)
          : await deps.llm.run(AI_TASK_DEFINITIONS.question, text, APP_DEADLINE_MS)
      if (!result.ok) return errorResponse('ai_unavailable', cors)
      return jsonResponse(200, { task, result: result.value }, cors)
    } catch {
      // Sem detalhe no log: nada de texto, token ou pessoa.
      deps.log('assistant: falha interna')
      return errorResponse('internal', cors)
    }
  }
}
