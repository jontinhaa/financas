import { z } from 'zod'

import { parseAllowedOrigins } from '../_shared/http.ts'
import { llmRouterFromEnv } from '../_shared/llm/index.ts'
import { userClient, verifyToken } from '../_shared/supabase.ts'
import { createAssistantHandler } from './handler.ts'

const log = (message: string) => console.log(message)
const gateSchema = z.enum(['ok', 'off', 'rate_limited'])

Deno.serve(
  createAssistantHandler({
    allowedOrigins: parseAllowedOrigins(Deno.env.get('ALLOWED_ORIGINS')),
    verifyToken,
    async aiAllowed(token) {
      const { data, error } = await userClient(token).rpc('ai_allowed')
      if (error !== null) throw new Error('ai_allowed falhou')
      return gateSchema.parse(data)
    },
    llm: llmRouterFromEnv(log),
    log,
  }),
)
