import { createSealedStorage, type Cipher, type PlainStore, type Vault } from './sealedStorage.ts'

function setup() {
  const box = new Map<string, string>()
  const files = new Map<string, string>()
  let made = 0
  const vault: Vault = {
    get: () => Promise.resolve(box.get('k') ?? null),
    set: (key) => Promise.resolve(void box.set('k', key)),
    clear: () => Promise.resolve(void box.delete('k')),
  }
  const store: PlainStore = {
    getItem: (name) => Promise.resolve(files.get(name) ?? null),
    setItem: (name, value) => Promise.resolve(void files.set(name, value)),
    removeItem: (name) => Promise.resolve(void files.delete(name)),
  }
  const cipher: Cipher = {
    newKey: () => Promise.resolve(`chave${String(++made)}`),
    seal: (key, label, plain) => Promise.resolve(JSON.stringify([key, label, plain.length, plain])),
    open: (key, label, sealed) => {
      const [k, l, , plain] = JSON.parse(sealed) as [string, string, number, string]
      return k === key && l === label
        ? Promise.resolve(plain)
        : Promise.reject(new Error('não abre'))
    },
  }
  return { box, files, storage: createSealedStorage(vault, store, cipher), keys: () => made }
}

describe('guarda da sessão', () => {
  it('grava e lê de volta', async () => {
    const { storage } = setup()
    await storage.setItem('sessao', 'texto')
    expect(await storage.getItem('sessao')).toBe('texto')
    expect(await storage.getItem('outro')).toBeNull()
  })

  it('duas gravações juntas usam a mesma chave', async () => {
    const { storage, keys } = setup()
    await Promise.all([storage.setItem('a', '1'), storage.setItem('b', '2')])
    expect(keys()).toBe(1)
    expect(await storage.getItem('a')).toBe('1')
  })

  it('texto trocado de nome não abre e é apagado', async () => {
    const { storage, files } = setup()
    await storage.setItem('a', '1')
    files.set('b', files.get('a') ?? '')
    expect(await storage.getItem('b')).toBeNull()
    expect(files.has('b')).toBe(false)
  })

  it('sem a chave, o que ficou gravado não serve', async () => {
    const { storage, box } = setup()
    await storage.setItem('a', '1')
    await storage.destroy()
    expect(box.size).toBe(0)
    expect(await storage.getItem('a')).toBeNull()
  })
})
