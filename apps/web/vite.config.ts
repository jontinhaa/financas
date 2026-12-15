import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

import { PWA_MANIFEST } from './src/features/pwa/manifest.ts'

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    // PWA (ADR 0013). O service worker guarda só a casca do app (HTML, JS, CSS,
    // ícones e fonte). Nada do Supabase passa por ele: sem runtimeCaching, as
    // chamadas de dados e de login vão direto para a rede e nunca ficam salvas
    // no aparelho.
    VitePWA({
      // Service worker próprio (src/sw/sw.ts): o compartilhar do Android chega por
      // POST, e só um SW escrito à mão recebe POST (aditivo ao ADR 0013).
      strategies: 'injectManifest',
      srcDir: 'src/sw',
      filename: 'sw.ts',
      // Versão nova não entra sozinha no meio do uso: o app pergunta (UpdatePrompt).
      registerType: 'prompt',
      // O registro é feito pelo UpdatePrompt (virtual:pwa-register/react), sem script inline.
      injectRegister: false,
      includeAssets: ['favicon.ico', 'apple-touch-icon-180x180.png', 'icon.svg'],
      manifest: PWA_MANIFEST,
      injectManifest: {
        globPatterns: ['**/*.{js,css,html,svg,png,ico,woff2}'],
        // A fonte vem em vários alfabetos; o app só usa o latino.
        globIgnores: ['**/*-{cyrillic,cyrillic-ext,greek,greek-ext,vietnamese}-*.woff2'],
      },
    }),
  ],
  // Lê o .env da raiz do monorepo (um arquivo só, ver .env.example). Só as
  // variáveis com prefixo VITE_ chegam ao navegador; o resto fica de fora.
  envDir: '../..',
  envPrefix: 'VITE_',
  build: {
    sourcemap: false,
    rolldownOptions: {
      output: {
        // Bibliotecas em pedaços próprios: mudam pouco, então ficam no cache do
        // navegador entre um deploy e outro; só o código do app é baixado de novo.
        codeSplitting: {
          groups: [
            // O Vite normaliza os caminhos com "/", inclusive no Windows.
            { name: 'react', test: /\/node_modules\/(react|react-dom|scheduler|react-router)\// },
            { name: 'supabase', test: /\/node_modules\/@supabase\// },
            // Zod só nos formulários (telas lazy): pedaço próprio, fora da carga inicial.
            { name: 'zod', test: /\/node_modules\/zod\// },
            // Recharts e o que só ele usa: só o gráfico do painel (lazy) baixa
            // este pedaço. Sem este grupo, ele cairia no "vendor" da carga inicial.
            {
              name: 'charts',
              test: /\/node_modules\/(recharts|d3-[a-z-]+|victory-vendor|internmap|decimal\.js-light|@reduxjs\/toolkit|redux|redux-thunk|reselect|immer|react-redux)\//,
            },
            { name: 'vendor', test: /\/node_modules\// },
          ],
        },
      },
    },
  },
})
