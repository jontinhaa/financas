/**
 * Manifest do PWA (ADR 0013), separado do vite.config.ts para ter teste.
 * O share_target é o "compartilhar" do Android (fatia 13b): só texto, por POST,
 * para o texto do comprovante nunca ir na URL.
 */
import type { ManifestOptions } from 'vite-plugin-pwa'

import { SHARE_ACTION } from '../share/shareInbox.ts'

export const PWA_MANIFEST: Partial<ManifestOptions> = {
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
  // Compartilhar do Android: só texto, por POST (o texto não vai na URL).
  share_target: {
    action: SHARE_ACTION,
    method: 'POST',
    enctype: 'application/x-www-form-urlencoded',
    params: { title: 'title', text: 'text' },
  },
}
