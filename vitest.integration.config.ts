import { defineConfig } from 'vitest/config'

// Testes de integração: falam com o Supabase local de verdade (Auth, PostgREST,
// Edge Functions e Mailpit). Rodam em sequência porque compartilham o banco.
// Comando: pnpm test:integration (precisa de `pnpm supabase start`).
export default defineConfig({
  test: {
    include: ['tests/integration/**/*.test.ts'],
    env: { TZ: 'UTC' },
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
})
