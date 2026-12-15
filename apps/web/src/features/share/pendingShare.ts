/**
 * O texto compartilhado que espera no sessionStorage do navegador (fatia 13b).
 * Sem sessionStorage (modo restrito), segue como se não houvesse nada.
 */
import {
  captureShared,
  clearShared,
  dropExpiredShared,
  peekShared,
  type PendingShare,
} from './shareInbox.ts'

export function readPendingShare(): PendingShare {
  try {
    return peekShared(window.sessionStorage, Date.now())
  } catch {
    return { state: 'none' }
  }
}

export function forgetPendingShare(): void {
  try {
    clearShared(window.sessionStorage)
  } catch {
    // Sem sessionStorage, não há o que apagar.
  }
}

/**
 * O texto não fica no aparelho depois de vencer, nem com a aba aberta: apaga
 * o vencido agora e agenda a limpeza para quando o que está lá vencer.
 */
function scheduleShareExpiry(): void {
  try {
    const wait = dropExpiredShared(window.sessionStorage, Date.now())
    if (wait !== null) window.setTimeout(scheduleShareExpiry, wait)
  } catch {
    // Sem sessionStorage, não há o que apagar.
  }
}

let watchingVisibility = false

/**
 * Com o PWA congelado em segundo plano, o timer pode não disparar: confere de
 * novo quando a aba volta a ficar visível. Registra uma vez só.
 */
export function watchShareExpiry(): void {
  if (watchingVisibility) return
  watchingVisibility = true
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return
    try {
      dropExpiredShared(window.sessionStorage, Date.now())
    } catch {
      // Sem sessionStorage, não há o que apagar.
    }
  })
}

/**
 * Na abertura do app: traz o texto que o service worker guardou e tira o
 * "?compartilhado=1" do endereço. Nunca falha: sem Cache ou sem storage, o
 * app abre normalmente.
 */
export async function capturePendingShare(): Promise<void> {
  watchShareExpiry()
  try {
    await captureShared(
      'caches' in window ? window.caches : undefined,
      window.sessionStorage,
      Date.now(),
    )
  } catch {
    // O app abre do mesmo jeito; a pessoa pode compartilhar de novo.
  }
  scheduleShareExpiry()
  try {
    const url = new URL(window.location.href)
    if (url.searchParams.has('compartilhado')) {
      url.searchParams.delete('compartilhado')
      window.history.replaceState(
        window.history.state,
        '',
        `${url.pathname}${url.search}${url.hash}`,
      )
    }
  } catch {
    // Endereço que não dá para reescrever: fica como está, sem texto nele.
  }
}
