import { z } from 'zod'

import { adminClient } from '../_shared/supabase.ts'
import { telegramApiFromEnv } from '../_shared/telegramApi.ts'
import { createMonitorsHandler, type DeliveryTarget, type TelegramNotifier } from './handler.ts'

const usersSchema = z.array(z.uuid())
const countSchema = z.number().int().min(0)
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)
const targetSchema = z.object({
  userId: z.uuid(),
  chatId: z.number().int(),
  quietStart: hhmm,
  quietEnd: hhmm,
})
const names = z.record(z.string(), z.string())
const claimedSchema = z.object({
  alerts: z.array(z.object({ id: z.uuid(), payload: z.unknown() })),
  categories: names,
  accounts: names,
  transactions: names,
  // Banco anterior à geladeira: sem o campo, nenhum nome de desejo.
  wishes: names.default({}),
})
/** Só os ids, para devolver à fila o que o banco já marcou quando o resto não confere. */
const claimedIdsSchema = z.object({ alerts: z.array(z.object({ id: z.uuid() })) })

const log = (message: string) => console.log(message)
const api = telegramApiFromEnv(log)
const notifier: TelegramNotifier | null =
  api === null
    ? null
    : {
        // Texto puro, sem parse_mode: nome de categoria ou descrição nunca vira
        // marcação. Sem prévia: link numa descrição importada não vira cartão.
        send: (chatId, text, keyboard) =>
          api.call('sendMessage', {
            chat_id: chatId,
            text,
            link_preview_options: { is_disabled: true },
            ...(keyboard === undefined ? {} : { reply_markup: keyboard }),
          }),
      }

Deno.serve(
  createMonitorsHandler({
    secret: Deno.env.get('MONITORS_SECRET'),
    now: () => new Date(),
    log,
    notifier,

    openStore() {
      const client = adminClient()

      async function release(userId: string, ids: readonly string[]) {
        const { error } = await client.rpc('release_telegram_alerts', {
          p_user_id: userId,
          p_ids: [...ids],
        })
        if (error !== null) throw new Error('release_telegram_alerts falhou')
      }

      return {
        async listUsers() {
          const { data, error } = await client.rpc('monitor_users')
          if (error !== null) throw new Error('monitor_users falhou')
          return usersSchema.parse(data)
        },
        async loadSnapshot(userId, window) {
          const { data, error } = await client.rpc('monitor_snapshot', {
            p_user_id: userId,
            p_from: window.from,
            p_until: window.until,
          })
          if (error !== null) throw new Error('monitor_snapshot falhou')
          return data as unknown
        },
        async saveAlerts(userId, drafts) {
          const { data, error } = await client.rpc('save_alerts', {
            p_user_id: userId,
            p_alerts: drafts,
          })
          if (error !== null) throw new Error('save_alerts falhou')
          return countSchema.parse(data)
        },
        async deliveryTargets() {
          const { data, error } = await client.rpc('telegram_delivery_targets')
          if (error !== null) throw new Error('telegram_delivery_targets falhou')
          // Cada vínculo à parte: um fora do formato não derruba a entrega dos outros.
          const targets: DeliveryTarget[] = []
          let skipped = 0
          for (const row of z.array(z.unknown()).parse(data)) {
            const parsed = targetSchema.safeParse(row)
            if (parsed.success) targets.push(parsed.data)
            else skipped += 1
          }
          if (skipped > 0) log(`monitors: ${String(skipped)} vínculos fora do formato pulados`)
          return targets
        },
        async claimTelegramAlerts(userId) {
          const { data, error } = await client.rpc('claim_telegram_alerts', {
            p_user_id: userId,
          })
          if (error !== null) throw new Error('claim_telegram_alerts falhou')
          const parsed = claimedSchema.safeParse(data)
          if (parsed.success) return parsed.data
          // O banco já marcou como enviados: devolve para a fila antes de desistir.
          const claimed = claimedIdsSchema.safeParse(data)
          if (claimed.success && claimed.data.alerts.length > 0) {
            await release(
              userId,
              claimed.data.alerts.map((alert) => alert.id),
            )
          }
          throw new Error('claim_telegram_alerts fora do formato')
        },
        releaseTelegramAlerts: release,
      }
    },
  }),
)
