/**
 * O Hermes não tem `crypto`. O domínio usa randomUUID; o supabase-js usa
 * getRandomValues; a importação usa subtle.digest para a chave de duplicidade.
 */
import * as ExpoCrypto from 'expo-crypto'

const native = {
  randomUUID: () => ExpoCrypto.randomUUID(),
  getRandomValues: <T extends Parameters<typeof ExpoCrypto.getRandomValues>[0]>(array: T) =>
    ExpoCrypto.getRandomValues(array),
  subtle: {
    digest: (algorithm: string | { name: string }, data: BufferSource) => {
      const name = typeof algorithm === 'string' ? algorithm : algorithm.name
      if (name !== 'SHA-256') throw new Error(`digest não suportado: ${name}`)
      return ExpoCrypto.digest(ExpoCrypto.CryptoDigestAlgorithm.SHA256, data)
    },
  },
}

const scope = globalThis as { crypto?: unknown }
scope.crypto ??= native
