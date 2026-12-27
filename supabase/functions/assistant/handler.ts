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
 *
 * Na lupa (task "lens", ADR 0037) a função primeiro busca no catálogo, sem
 * rede, as 12 telas candidatas. Sem candidata, responde "nenhuma" sem gastar
 * cota. Com candidatas, a IA só escolhe ids entre elas, e a trava (settleLens)
 * descarta o que vier de fora e rebaixa a cobertura quando não combina.
 */
import { z } from 'zod'

import { PHRASE_MAX_LENGTH } from '../../../packages/core/src/phrase/entryPhrase.ts'
import {
  AI_TASK_DEFINITIONS,
  AI_TASKS,
  lensAiTask,
} from '../../../packages/core/src/assistant/aiTasks.ts'
import { CATALOG } from '../../../packages/core/src/insights/catalog.ts'
import {
  lensCandidates,
  NO_LENS_ANSWER,
  settleLens,
} from '../../../packages/core/src/insights/lens/answer.ts'
import { bearerToken, isAppToken, type Claims } from '../_shared/auth.ts'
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
  async function lens(token: string, text: string, cors: Headers): Promise<Response> {
    const candidates = lensCandidates(text, CATALOG)
    // Nada no catálogo lembra a pergunta: a IA não teria o que escolher.
    if (candidates.length === 0)
      return jsonResponse(200, { task: 'lens', result: NO_LENS_ANSWER }, cors)

    const gate = await deps.aiAllowed(token)
    if (gate === 'off') return errorResponse('ai_off', cors)
    if (gate === 'rate_limited') return errorResponse('rate_limited', cors)

    const result = await deps.llm.run(lensAiTask(candidates), text, APP_DEADLINE_MS)
    if (!result.ok) return errorResponse('ai_unavailable', cors)
    const answer = settleLens(
      result.value,
      candidates.map((entry) => entry.id),
      CATALOG,
    )
    return jsonResponse(200, { task: 'lens', result: answer }, cors)
  }

  return async (req: Request): Promise<Response> => {
    const cors = corsHeaders(req.headers.get('Origin'), deps.allowedOrigins)
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors })
    if (req.method !== 'POST') return errorResponse('method_not_allowed', cors)

    try {
      const token = bearerToken(req)
      const claims = token === null ? null : await deps.verifyToken(token)
      if (token === null || claims === null || isAppToken(claims)) {
        return errorResponse('unauthorized', cors)
      }
      if (claims.aal !== 'aal2') return errorResponse('mfa_required', cors)

      const body = bodySchema.safeParse(await readJson(req, 2048))
      if (!body.success) return errorResponse('invalid_input', cors)

      // Sem provedor configurado, nem gasta a cota do dia.
      if (!deps.llm.enabled) return errorResponse('ai_unavailable', cors)

      const { task, text } = body.data
      if (task === 'lens') return await lens(token, text, cors)

      const gate = await deps.aiAllowed(token)
      if (gate === 'off') return errorResponse('ai_off', cors)
      if (gate === 'rate_limited') return errorResponse('rate_limited', cors)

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
