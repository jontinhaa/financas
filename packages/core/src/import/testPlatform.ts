/**
 * Só para testes: a plataforma do Node (TextDecoder e crypto.subtle), pega do
 * globalThis porque o core compila sem os tipos do DOM e do Node.
 */
import type { Charset, ImportPlatform } from './types.ts'

interface WebGlobals {
  TextDecoder: new (label: string) => { decode: (bytes: Uint8Array) => string }
  TextEncoder: new () => { encode: (text: string) => Uint8Array }
  crypto: { subtle: { digest: (algorithm: string, data: Uint8Array) => Promise<ArrayBuffer> } }
}

const web = globalThis as unknown as WebGlobals

export const nodePlatform: ImportPlatform = {
  decode: (bytes: Uint8Array, charset: Charset) => new web.TextDecoder(charset).decode(bytes),
}

export async function sha256Hex(text: string): Promise<string> {
  const digest = await web.crypto.subtle.digest('SHA-256', new web.TextEncoder().encode(text))
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

export function utf8Bytes(text: string): Uint8Array {
  return new web.TextEncoder().encode(text)
}

/** Texto em Windows-1252 (Latin-1 basta para os acentos do português). */
export function latin1Bytes(text: string): Uint8Array {
  const bytes = new Uint8Array(text.length)
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i)
    if (code > 0xff) throw new RangeError(`fora do Latin-1 na posição ${String(i)}`)
    bytes[i] = code
  }
  return bytes
}
