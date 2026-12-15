import { describe, expect, it } from 'vitest'

import {
  acceptsShareFrom,
  captureShared,
  clearShared,
  dropExpiredShared,
  peekShared,
  purgeStaleShared,
  readSharedForm,
  SHARE_CACHE,
  SHARE_CACHE_KEY,
  SHARE_TTL_MS,
  stashShared,
  type KeyValueStore,
} from './shareInbox.ts'

/** CacheStorage em memória, com o que os testes precisam. */
function memoryCaches() {
  const stores = new Map<string, Map<string, string>>()
  const caches = {
    open: (name: string) => {
      const store = stores.get(name) ?? new Map<string, string>()
      stores.set(name, store)
      return Promise.resolve({
        put: async (key: string, res: Response) => {
          store.set(key, await res.text())
        },
        match: (key: string) =>
          Promise.resolve(store.has(key) ? new Response(store.get(key)) : undefined),
        delete: (key: string) => Promise.resolve(store.delete(key)),
      })
    },
  } as unknown as CacheStorage
  return { caches, stores }
}

function memoryStorage(): KeyValueStore {
  const map = new Map<string, string>()
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v)
    },
    removeItem: (k) => {
      map.delete(k)
    },
  }
}

function form(fields: Record<string, string>): FormData {
  const data = new FormData()
  for (const [k, v] of Object.entries(fields)) data.append(k, v)
  return data
}

describe('readSharedForm', () => {
  it('lê o texto e junta o título quando ele traz conteúdo novo', () => {
    expect(readSharedForm(form({ text: 'almoço 32 inter' }))).toBe('almoço 32 inter')
    expect(readSharedForm(form({ title: 'Comprovante', text: 'R$ 32,00' }))).toBe(
      'Comprovante\nR$ 32,00',
    )
    expect(readSharedForm(form({ title: 'R$ 32,00', text: 'Pix R$ 32,00' }))).toBe('Pix R$ 32,00')
  })

  it('ignora url, vazio vira null e corta no teto', () => {
    expect(readSharedForm(form({ url: 'https://exemplo.test' }))).toBeNull()
    expect(readSharedForm(form({ text: '   ' }))).toBeNull()
    expect(readSharedForm(form({ text: 'x'.repeat(5000) }))?.length).toBe(2000)
  })
})

describe('acceptsShareFrom', () => {
  const origin = 'https://financas.exemplo.test'
  it('aceita o compartilhar do Android (sem referrer) e o próprio app', () => {
    expect(acceptsShareFrom('', origin)).toBe(true)
    expect(acceptsShareFrom('about:client', origin)).toBe(true)
    expect(acceptsShareFrom(`${origin}/configuracoes`, origin)).toBe(true)
  })

  it('recusa formulário de outro site e referrer estranho', () => {
    expect(acceptsShareFrom('https://outro.exemplo.test/pagina', origin)).toBe(false)
    expect(acceptsShareFrom('http://financas.exemplo.test/', origin)).toBe(false)
    expect(acceptsShareFrom('não é url', origin)).toBe(false)
  })
})

describe('caixa de entrada do compartilhar', () => {
  it('service worker guarda; o app tira do Cache, apaga lá e põe no sessionStorage', async () => {
    const { caches, stores } = memoryCaches()
    const storage = memoryStorage()
    await stashShared(caches, 'almoço 32 inter', 1000)
    await captureShared(caches, storage, 2000)
    expect(stores.get(SHARE_CACHE)?.has(SHARE_CACHE_KEY)).toBe(false)
    expect(peekShared(storage, 3000)).toEqual({ state: 'fresh', text: 'almoço 32 inter' })
    clearShared(storage)
    expect(peekShared(storage, 3000)).toEqual({ state: 'none' })
  })

  it('passou de 10 minutos: some do Cache e não chega à caixa', async () => {
    const { caches, stores } = memoryCaches()
    const storage = memoryStorage()
    await stashShared(caches, 'velho', 0)
    await purgeStaleShared(caches, SHARE_TTL_MS + 1)
    expect(stores.get(SHARE_CACHE)?.has(SHARE_CACHE_KEY)).toBe(false)

    await stashShared(caches, 'velho', 0)
    await captureShared(caches, storage, SHARE_TTL_MS + 1)
    expect(peekShared(storage, SHARE_TTL_MS + 1)).toEqual({ state: 'none' })
  })

  it('no sessionStorage, também expira', async () => {
    const { caches } = memoryCaches()
    const storage = memoryStorage()
    await stashShared(caches, 'almoço 32 inter', 0)
    await captureShared(caches, storage, 0)
    expect(peekShared(storage, SHARE_TTL_MS + 1)).toEqual({ state: 'expired' })
  })

  it('o vencido sai do sessionStorage; o fresco fica e diz quando vence', async () => {
    const { caches } = memoryCaches()
    const storage = memoryStorage()
    await stashShared(caches, 'almoço 32 inter', 0)
    await captureShared(caches, storage, 0)
    expect(dropExpiredShared(storage, 1000)).toBe(SHARE_TTL_MS - 1000 + 1)
    expect(peekShared(storage, 1000)).toEqual({ state: 'fresh', text: 'almoço 32 inter' })
    expect(dropExpiredShared(storage, SHARE_TTL_MS + 1)).toBeNull()
    expect(peekShared(storage, 0)).toEqual({ state: 'none' })
    expect(dropExpiredShared(storage, 0)).toBeNull()
  })

  it('sem Cache (sem service worker), não faz nada', async () => {
    const storage = memoryStorage()
    await captureShared(undefined, storage, 0)
    expect(peekShared(storage, 0)).toEqual({ state: 'none' })
  })
})
