/**
 * Service worker do app (fatia 13b, aditivo ao ADR 0013). Faz o que o
 * `generateSW` fazia (precache da casca, rota de navegação para o
 * index.html, limpeza de caches antigos, troca de versão só quando a pessoa
 * pede) e recebe o "compartilhar" do Android por POST, para o texto não ir
 * na URL. Nenhuma resposta da API passa por aqui, e o corpo compartilhado
 * nunca vai para o console.
 */
import {
  cleanupOutdatedCaches,
  createHandlerBoundToURL,
  precacheAndRoute,
} from 'workbox-precaching'
import { NavigationRoute, registerRoute } from 'workbox-routing'

import {
  acceptsShareFrom,
  purgeStaleShared,
  readSharedForm,
  SHARE_ACTION,
  SHARE_LANDING,
  stashShared,
} from '../features/share/shareInbox.ts'

declare const self: ServiceWorkerGlobalScope & {
  __WB_MANIFEST: (string | { url: string; revision: string | null })[]
}

/**
 * Guarda o texto e manda para o Início. Falhou, ou veio de outro site? Vai
 * para o Início do mesmo jeito, sem guardar nada.
 */
async function receiveShare(request: Request): Promise<Response> {
  if (!acceptsShareFrom(request.referrer, self.location.origin)) {
    return Response.redirect(new URL('/', self.location.origin).href, 303)
  }
  try {
    const text = readSharedForm(await request.formData())
    if (text !== null) await stashShared(self.caches, text, Date.now())
  } catch {
    // Sem detalhe: o erro poderia citar o conteúdo.
  }
  return Response.redirect(new URL(SHARE_LANDING, self.location.origin).href, 303)
}

// Antes das rotas do Workbox: o compartilhar é POST, e elas só tratam GET.
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url)
  if (
    event.request.method === 'POST' &&
    url.origin === self.location.origin &&
    url.pathname === SHARE_ACTION
  ) {
    event.respondWith(receiveShare(event.request))
  }
})

precacheAndRoute(self.__WB_MANIFEST)
cleanupOutdatedCaches()
registerRoute(new NavigationRoute(createHandlerBoundToURL('/index.html')))

// O UpdatePrompt (registerType: 'prompt') pede a troca de versão com esta mensagem.
self.addEventListener('message', (event) => {
  if ((event.data as { type?: unknown } | null)?.type === 'SKIP_WAITING') void self.skipWaiting()
})

self.addEventListener('activate', (event) => {
  event.waitUntil(purgeStaleShared(self.caches, Date.now()))
})
