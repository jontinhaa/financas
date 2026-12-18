import { describe, expect, it } from 'vitest'

import {
  captureConsent,
  clearConsent,
  CONSENT_STORAGE_KEY,
  CONSENT_TTL_MS,
  peekConsent,
  type KeyValueStore,
} from './pendingConsent.ts'

function memory(): KeyValueStore & { data: Map<string, string> } {
  const data = new Map<string, string>()
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value)
    },
    removeItem: (key) => {
      data.delete(key)
    },
  }
}

const ID = '3ydteivc756nsggdb5hcrws5ntinrmhb'
const NOW = 1_800_000_000_000

describe('captureConsent', () => {
  it('guarda o id da tela de consentimento e devolve o endereço limpo', () => {
    const storage = memory()
    const clean = captureConsent(
      `https://app.test/oauth/consent?authorization_id=${ID}`,
      storage,
      NOW,
    )
    expect(clean).toBe('/oauth/consent')
    expect(peekConsent(storage, NOW)).toEqual({ state: 'fresh', id: ID })
  })

  it('id malformado: limpa o endereço, mas não guarda', () => {
    const storage = memory()
    const clean = captureConsent(
      'https://app.test/oauth/consent?authorization_id=../../x',
      storage,
      NOW,
    )
    expect(clean).toBe('/oauth/consent')
    expect(storage.data.size).toBe(0)
  })

  it('outras telas e consentimento sem id: nada a fazer', () => {
    const storage = memory()
    expect(captureConsent(`https://app.test/?authorization_id=${ID}`, storage, NOW)).toBeNull()
    expect(captureConsent('https://app.test/oauth/consent', storage, NOW)).toBeNull()
    expect(storage.data.size).toBe(0)
  })

  it('um pedido novo substitui o anterior', () => {
    const storage = memory()
    captureConsent(`https://app.test/oauth/consent?authorization_id=${'a'.repeat(32)}`, storage, 1)
    captureConsent(`https://app.test/oauth/consent?authorization_id=${ID}`, storage, NOW)
    expect(peekConsent(storage, NOW)).toEqual({ state: 'fresh', id: ID })
  })
})

describe('peekConsent', () => {
  it('nada guardado', () => {
    expect(peekConsent(memory(), NOW)).toEqual({ state: 'none' })
  })

  it('vale 10 minutos, depois vence', () => {
    const storage = memory()
    captureConsent(`https://app.test/oauth/consent?authorization_id=${ID}`, storage, NOW)
    expect(peekConsent(storage, NOW + CONSENT_TTL_MS).state).toBe('fresh')
    expect(peekConsent(storage, NOW + CONSENT_TTL_MS + 1).state).toBe('expired')
  })

  it('relógio que voltou ou valor ilegível: vencido', () => {
    const storage = memory()
    captureConsent(`https://app.test/oauth/consent?authorization_id=${ID}`, storage, NOW)
    expect(peekConsent(storage, NOW - 1).state).toBe('expired')
    storage.setItem(CONSENT_STORAGE_KEY, '{lixo')
    expect(peekConsent(storage, NOW).state).toBe('expired')
    storage.setItem(CONSENT_STORAGE_KEY, JSON.stringify({ id: '../x', at: NOW }))
    expect(peekConsent(storage, NOW).state).toBe('expired')
  })

  it('clearConsent apaga', () => {
    const storage = memory()
    captureConsent(`https://app.test/oauth/consent?authorization_id=${ID}`, storage, NOW)
    clearConsent(storage)
    expect(peekConsent(storage, NOW)).toEqual({ state: 'none' })
  })
})
