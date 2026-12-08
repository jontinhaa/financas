import { z } from 'zod'

import { adminClient } from '../_shared/supabase.ts'
import { createMonitorsHandler } from './handler.ts'

const usersSchema = z.array(z.uuid())
const countSchema = z.number().int().min(0)

Deno.serve(
  createMonitorsHandler({
    secret: Deno.env.get('MONITORS_SECRET'),
    now: () => new Date(),
    log: (message) => console.log(message),

    openStore() {
      const client = adminClient()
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
      }
    },
  }),
)
