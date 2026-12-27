/**
 * Guarda da sessão no aparelho (ADR 0040).
 *
 * A sessão do Supabase é grande demais para o cofre do Android, que só garante
 * valores pequenos. Então o cofre guarda uma chave AES-256 e o texto cifrado
 * (AES-GCM) fica no SQLite. Sem a chave, o arquivo não diz nada.
 */
export interface Vault {
  get: () => Promise<string | null>
  set: (key: string) => Promise<void>
  clear: () => Promise<void>
}

export interface PlainStore {
  getItem: (name: string) => Promise<string | null>
  setItem: (name: string, value: string) => Promise<void>
  removeItem: (name: string) => Promise<void>
}

export interface Cipher {
  newKey: () => Promise<string>
  /** `label` amarra o texto ao nome: trocar um registro pelo outro não abre. */
  seal: (key: string, label: string, plain: string) => Promise<string>
  open: (key: string, label: string, sealed: string) => Promise<string>
}

export type SealedStorage = PlainStore & { destroy: () => Promise<void> }

export function createSealedStorage(
  vault: Vault,
  store: PlainStore,
  cipher: Cipher,
): SealedStorage {
  // Uma leitura do cofre por vez: duas gravações juntas não criam duas chaves.
  let pending: Promise<string> | null = null

  async function readOrCreateKey(): Promise<string> {
    const saved = await vault.get()
    if (saved !== null) return saved
    const created = await cipher.newKey()
    await vault.set(created)
    return created
  }

  const key = () => {
    pending ??= readOrCreateKey().catch((error: unknown) => {
      pending = null
      throw error
    })
    return pending
  }

  /**
   * Uma operação por nome de cada vez, na ordem em que foi pedida: cifrar demora,
   * e uma gravação antiga não pode cair por cima da nova nem do que foi apagado.
   */
  const lines = new Map<string, Promise<unknown>>()
  function inOrder<T>(name: string, run: () => Promise<T>): Promise<T> {
    const turn = (lines.get(name) ?? Promise.resolve()).then(run, run)
    lines.set(name, turn)
    return turn
  }

  return {
    getItem: (name) =>
      inOrder(name, async () => {
        const sealed = await store.getItem(name)
        if (sealed === null) return null
        try {
          return await cipher.open(await key(), name, sealed)
        } catch {
          // Chave perdida (aparelho restaurado) ou arquivo mexido: a pessoa entra de novo.
          await store.removeItem(name)
          return null
        }
      }),
    setItem: (name, value) =>
      inOrder(name, async () => {
        await store.setItem(name, await cipher.seal(await key(), name, value))
      }),
    removeItem: (name) => inOrder(name, () => store.removeItem(name)),
    async destroy() {
      // Uma gravação no meio do caminho criaria outra chave depois de limpar.
      await Promise.allSettled([...lines.values()])
      pending = null
      await vault.clear()
    },
  }
}
