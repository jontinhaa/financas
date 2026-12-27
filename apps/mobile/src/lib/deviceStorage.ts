import {
  AESEncryptionKey,
  AESSealedData,
  aesDecryptAsync,
  aesEncryptAsync,
  AESKeySize,
} from 'expo-crypto'
import * as SecureStore from 'expo-secure-store'
import Storage from 'expo-sqlite/kv-store'

import { createSealedStorage, type Cipher, type Vault } from './sealedStorage.ts'

const KEY_NAME = 'fin4n.chave-da-sessao'
const options: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
}

const vault: Vault = {
  get: () => SecureStore.getItemAsync(KEY_NAME, options),
  set: (key) => SecureStore.setItemAsync(KEY_NAME, key, options),
  clear: () => SecureStore.deleteItemAsync(KEY_NAME, options),
}

const bytes = (text: string) => new TextEncoder().encode(text)

const importKey = (key: string): Promise<AESEncryptionKey> =>
  // O pacote tipa o retorno com a classe nativa, que é a mesma coisa.
  // eslint-disable-next-line @typescript-eslint/no-unsafe-class-instance-assignment
  AESEncryptionKey.import(key, 'base64')

const cipher: Cipher = {
  newKey: async () => (await AESEncryptionKey.generate(AESKeySize.AES256)).encoded('base64'),
  async seal(key, label, plain) {
    const sealed = await aesEncryptAsync(bytes(plain), await importKey(key), {
      additionalData: bytes(label),
    })
    return sealed.combined('base64')
  },
  async open(key, label, sealed) {
    const plain = await aesDecryptAsync(AESSealedData.fromCombined(sealed), await importKey(key), {
      additionalData: bytes(label),
      output: 'bytes',
    })
    return new TextDecoder().decode(plain)
  },
}

/** Sessão do Supabase, cifrada. */
export const sessionStorage = createSealedStorage(vault, Storage, cipher)

/** Preferências do aparelho: nada de dado financeiro nem de pessoa aqui. */
export const prefs = {
  get: (name: string) => Storage.getItemSync(`pref:${name}`),
  set: (name: string, value: string) => {
    Storage.setItemSync(`pref:${name}`, value)
  },
}
