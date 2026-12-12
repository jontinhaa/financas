import { defineConfig } from 'vitest/config'

// Três projetos: o core e os scripts rodam em Node puro; o web roda em jsdom com
// Testing Library. Os testes rodam em UTC, não no fuso da máquina: assim, qualquer
// código que dependa sem querer do fuso local (em vez de America/Belem) quebra aqui.
export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: 'core',
          include: ['packages/*/src/**/*.test.ts'],
          environment: 'node',
          env: { TZ: 'UTC' },
        },
      },
      {
        test: {
          name: 'scripts',
          include: ['scripts/**/*.test.mjs'],
          environment: 'node',
          env: { TZ: 'UTC' },
        },
      },
      {
        test: {
          name: 'web',
          include: ['apps/web/src/**/*.test.{ts,tsx}'],
          environment: 'jsdom',
          setupFiles: ['apps/web/src/test/setup.ts'],
          env: { TZ: 'UTC' },
        },
      },
    ],
  },
})
