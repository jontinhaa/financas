/** Aparelho dos testes: tudo em memória. */
const sealed = new Map<string, string>()
const plain = new Map<string, string>()

export const sessionStorage = {
  getItem: (name: string) => Promise.resolve(sealed.get(name) ?? null),
  setItem: (name: string, value: string) => {
    sealed.set(name, value)
    return Promise.resolve()
  },
  removeItem: (name: string) => {
    sealed.delete(name)
    return Promise.resolve()
  },
  destroy: () => {
    sealed.clear()
    return Promise.resolve()
  },
}

export const prefs = {
  get: (name: string) => plain.get(name) ?? null,
  set: (name: string, value: string) => {
    plain.set(name, value)
  },
}
