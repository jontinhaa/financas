/**
 * O pedaço do update do Telegram que o bot usa, validado com Zod (AGENTS.md:
 * payload do webhook é entrada a validar). Campos a mais são ignorados; tipo
 * de update que o bot não trata (foto, grupo, edição) não passa. Áudio de voz
 * entra (fatia 13); o arquivo em si é baixado depois, só se tudo permitir.
 */
import { z } from 'zod'

/** Maior texto que o Telegram manda numa mensagem. */
export const TELEGRAM_TEXT_MAX = 4096

const chat = z.object({
  id: z.number().int(),
  type: z.string(),
})

/** Áudio de voz (o microfone do Telegram). Só os campos que o bot usa. */
const voice = z.object({
  file_id: z.string().min(1).max(200),
  duration: z.number().int().nonnegative(),
  file_size: z.number().int().nonnegative().optional(),
  mime_type: z.string().max(100).optional(),
})

/** Só a presença importa: arquivo de áudio e vídeo-nota recebem uma dica, não são abertos. */
const present = z.object({}).loose()

const message = z.object({
  message_id: z.number().int(),
  chat,
  text: z.string().max(TELEGRAM_TEXT_MAX).optional(),
  voice: voice.optional(),
  audio: present.optional(),
  video_note: present.optional(),
  // Encaminhada (versões novas e antigas da Bot API): voz de outra pessoa não vai ao provedor.
  forward_origin: present.optional(),
  forward_from: present.optional(),
  forward_from_chat: present.optional(),
  forward_date: z.number().int().optional(),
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
