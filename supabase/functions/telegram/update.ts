/**
 * O pedaço do update do Telegram que o bot usa, validado com Zod (AGENTS.md:
 * payload do webhook é entrada a validar). Campos a mais são ignorados; tipo
 * de update que o bot não trata (foto, grupo, edição) não passa.
 */
import { z } from 'zod'

/** Maior texto que o Telegram manda numa mensagem. */
export const TELEGRAM_TEXT_MAX = 4096

const chat = z.object({
  id: z.number().int(),
  type: z.string(),
})

const message = z.object({
  message_id: z.number().int(),
  chat,
  text: z.string().max(TELEGRAM_TEXT_MAX).optional(),
})

const callbackQuery = z.object({
  id: z.string().min(1).max(200),
  data: z.string().max(64).optional(),
  // Mensagem antiga demais pode vir sem conteúdo; aí o bot só responde o toque.
  message: z
    .object({
      message_id: z.number().int(),
      chat,
    })
    .optional(),
})

export const updateSchema = z.object({
  update_id: z.number().int().nonnegative(),
  message: message.optional(),
  callback_query: callbackQuery.optional(),
})

export type TelegramUpdate = z.infer<typeof updateSchema>
export type TelegramMessage = z.infer<typeof message>
export type TelegramCallbackQuery = z.infer<typeof callbackQuery>
