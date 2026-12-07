import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    include: ['packages/*/src/**/*.test.ts', 'apps/*/src/**/*.test.{ts,tsx}'],
    // Os testes rodam em UTC, não no fuso da máquina: assim, qualquer código que
    // dependa sem querer do fuso local (em vez de America/Belem) quebra aqui.
    env: { TZ: 'UTC' },
  },
})
