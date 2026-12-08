import { parseAllowedOrigins } from '../_shared/http.ts'
import { adminClient, verifyToken } from '../_shared/supabase.ts'
import { createAccountDeleteHandler } from './handler.ts'

Deno.serve(
  createAccountDeleteHandler({
    allowedOrigins: parseAllowedOrigins(Deno.env.get('ALLOWED_ORIGINS')),
    verifyToken,
    nowSeconds: () => Math.floor(Date.now() / 1000),

    async deleteUser(userId) {
      const { error } = await adminClient().auth.admin.deleteUser(userId)
      if (error !== null) throw new Error('deleteUser falhou')
    },
  }),
)
