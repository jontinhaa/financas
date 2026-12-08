import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [react(), tailwindcss()],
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
            { name: 'vendor', test: /\/node_modules\// },
          ],
        },
      },
    },
  },
})
