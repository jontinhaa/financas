/**
 * Manifest do PWA (ADR 0013), separado do vite.config.ts para ter teste.
 * O share_target é o "compartilhar" do Android (fatia 13b): só texto, por POST,
 * para o texto do comprovante nunca ir na URL.
 */
import type { ManifestOptions } from 'vite-plugin-pwa'

import { SHARE_ACTION } from '../share/shareInbox.ts'

export const PWA_MANIFEST: Partial<ManifestOptions> = {
  name: 'Fin4n',
  short_name: 'Fin4n',
  description: 'Suas finanças pessoais no celular e no PC.',
  lang: 'pt-BR',
  dir: 'ltr',
  start_url: '/',
  scope: '/',
  display: 'standalone',
  // Fundo do tema Noite (index.css, ADR 0033): splash e barra do sistema pretos.
  background_color: '#000000',
  theme_color: '#000000',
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
