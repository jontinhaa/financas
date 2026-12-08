import { describe, expect, it } from 'vitest'

import { clearRuntimeCaches } from './clearRuntimeCaches.ts'

function fakeStorage(names: string[]) {
  const deleted: string[] = []
  const storage = {
    keys: () => Promise.resolve(names),
    delete: (name: string) => {
      deleted.push(name)
      return Promise.resolve(true)
    },
  } as unknown as CacheStorage
  return { storage, deleted }
}

describe('clearRuntimeCaches', () => {
  it('apaga tudo menos o precache da casca do app', async () => {
    const { storage, deleted } = fakeStorage([
      'workbox-precache-v2-https://app.exemplo.test/',
      'dados-api',
      'imagens',
    ])
    await clearRuntimeCaches(storage)
    expect(deleted).toEqual(['dados-api', 'imagens'])
  })

  it('sem Cache Storage não faz nada nem quebra', async () => {
    await expect(clearRuntimeCaches(undefined)).resolves.toBeUndefined()
  })

  it('erro do navegador não impede a saída', async () => {
    const storage = { keys: () => Promise.reject(new Error('negado')) } as unknown as CacheStorage
    await expect(clearRuntimeCaches(storage)).resolves.toBeUndefined()
  })
})
