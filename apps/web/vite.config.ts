import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    // PWA (ADR 0013). O service worker guarda só a casca do app (HTML, JS, CSS,
    // ícones e fonte). Nada do Supabase passa por ele: sem runtimeCaching, as
    // chamadas de dados e de login vão direto para a rede e nunca ficam salvas
    // no aparelho.
    VitePWA({
      // Versão nova não entra sozinha no meio do uso: o app pergunta (UpdatePrompt).
      registerType: 'prompt',
      // O registro é feito pelo UpdatePrompt (virtual:pwa-register/react), sem script inline.
      injectRegister: false,
      includeAssets: ['favicon.ico', 'apple-touch-icon-180x180.png', 'icon.svg'],
      manifest: {
        name: 'Finanças',
        short_name: 'Finanças',
        description: 'Suas finanças pessoais no celular e no PC.',
        lang: 'pt-BR',
        dir: 'ltr',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        // Cores do tema claro (index.css): fundo e primária.
        background_color: '#f6f4ee',
        theme_color: '#0f4d44',
        icons: [
          { src: 'pwa-64x64.png', sizes: '64x64', type: 'image/png' },
          { src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png' },
          {
            src: 'maskable-icon-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,ico,woff2}'],
        // A fonte vem em vários alfabetos; o app só usa o latino.
        globIgnores: ['**/*-{cyrillic,cyrillic-ext,greek,greek-ext,vietnamese}-*.woff2'],
        navigateFallback: '/index.html',
        cleanupOutdatedCaches: true,
        // De propósito vazio: nenhuma resposta da API vai para o cache.
        runtimeCaching: [],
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
