/**
 * O que o core da importação precisa do navegador (ADR 0014): decodificar os
 * bytes do arquivo e calcular o SHA-256 do hash de importação. O arquivo é
 * lido aqui, no aparelho; nada dele sai além das linhas lidas.
 */
import type { ImportPlatform } from '@financas/core'

export const browserImportPlatform: ImportPlatform = {
  decode: (bytes, charset) => new TextDecoder(charset).decode(bytes),
}

export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('')
}

/** Bytes de um arquivo escolhido no <input type="file">. */
export async function readFileBytes(file: Blob): Promise<Uint8Array> {
  return new Uint8Array(await file.arrayBuffer())
}
