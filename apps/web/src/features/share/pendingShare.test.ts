import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { SHARE_STORAGE_KEY, SHARE_TTL_MS } from './shareInbox.ts'

function setVisibility(state: DocumentVisibilityState) {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state })
}

/** Módulo novo a cada teste: a guarda de registro único não vaza entre eles. */
async function freshWatch() {
  vi.resetModules()
  const { watchShareExpiry } = await import('./pendingShare.ts')
  return watchShareExpiry
}

/** Ouvintes registrados no teste, removidos no fim para não somar entre testes. */
const added: [string, EventListenerOrEventListenerObject][] = []

beforeEach(() => {
  const original = document.addEventListener.bind(document)
  vi.spyOn(document, 'addEventListener').mockImplementation(
    (type: string, listener: EventListenerOrEventListenerObject) => {
      added.push([type, listener])
      original(type, listener)
    },
  )
})

afterEach(() => {
  for (const [type, listener] of added.splice(0)) document.removeEventListener(type, listener)
  window.sessionStorage.clear()
  vi.restoreAllMocks()
})

describe('watchShareExpiry', () => {
  it('registra o ouvinte uma vez só', async () => {
    const watchShareExpiry = await freshWatch()
    watchShareExpiry()
    watchShareExpiry()
    expect(added.filter(([type]) => type === 'visibilitychange')).toHaveLength(1)
  })

  it('quando a aba volta a ficar visível, apaga o texto vencido', async () => {
    const watchShareExpiry = await freshWatch()
    watchShareExpiry()
    const old = JSON.stringify({ text: 'almoço 32 inter', at: Date.now() - SHARE_TTL_MS - 1000 })
    window.sessionStorage.setItem(SHARE_STORAGE_KEY, old)
    setVisibility('hidden')
    document.dispatchEvent(new Event('visibilitychange'))
    expect(window.sessionStorage.getItem(SHARE_STORAGE_KEY)).toBe(old)

    setVisibility('visible')
    document.dispatchEvent(new Event('visibilitychange'))
    expect(window.sessionStorage.getItem(SHARE_STORAGE_KEY)).toBeNull()
  })

  it('o texto ainda válido fica', async () => {
    const watchShareExpiry = await freshWatch()
    watchShareExpiry()
    const fresh = JSON.stringify({ text: 'almoço 32 inter', at: Date.now() })
    window.sessionStorage.setItem(SHARE_STORAGE_KEY, fresh)
    setVisibility('visible')
    document.dispatchEvent(new Event('visibilitychange'))
    expect(window.sessionStorage.getItem(SHARE_STORAGE_KEY)).toBe(fresh)
  })
})
