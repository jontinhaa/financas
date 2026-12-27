/** QA do APK: a ordem das gravações no disco cifrado. */
import { createSealedStorage } from './sealedStorage.ts'

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))

/** A primeira cifra demora mais que a segunda, como um texto grande no aparelho. */
function setup() {
  const disk = new Map<string, string>()
  let calls = 0
  return createSealedStorage(
    {
      get: () => Promise.resolve('k'),
      set: () => Promise.resolve(),
      clear: () => Promise.resolve(),
    },
    {
      getItem: (n) => Promise.resolve(disk.get(n) ?? null),
      setItem: (n, v) => Promise.resolve(void disk.set(n, v)),
      removeItem: (n) => Promise.resolve(void disk.delete(n)),
    },
    {
      newKey: () => Promise.resolve('k'),
      seal: async (_key, _label, plain) => {
        await wait(calls++ === 0 ? 30 : 1)
        return plain
      },
      open: (_key, _label, sealed) => Promise.resolve(sealed),
    },
  )
}

describe('QA: disco cifrado', () => {
  it('E3 a gravação pedida por último é a que fica', async () => {
    const storage = setup()
    await Promise.all([storage.setItem('fila', '2 itens'), storage.setItem('fila', '3 itens')])
    expect(await storage.getItem('fila')).toBe('3 itens')
  })

  it('E3 apagar vence a gravação que ainda estava cifrando', async () => {
    const storage = setup()
    const saving = storage.setItem('fila', 'velha')
    await storage.removeItem('fila')
    await saving
    expect(await storage.getItem('fila')).toBeNull()
  })
})
