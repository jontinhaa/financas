// Ícones da PWA gerados a partir de public/icon.svg. Para refazer depois de
// mudar o SVG (uma vez, sem virar dependência do projeto):
//   pnpm dlx @vite-pwa/assets-generator@2.0.0
// O SVG já tem fundo cheio e a marca dentro da zona segura (80% do centro),
// então nenhum ícone precisa de margem.
const background = '#0f4d44' // --primary do tema claro (index.css)

export default {
  headLinkOptions: { preset: '2023' },
  preset: {
    transparent: { sizes: [64, 192, 512], favicons: [[48, 'favicon.ico']], padding: 0 },
    maskable: { sizes: [512], padding: 0, resizeOptions: { background } },
    apple: { sizes: [180], padding: 0, resizeOptions: { background } },
  },
  images: ['public/icon.svg'],
}
