/**
 * Descobre a codificação do arquivo. Bancos brasileiros ainda mandam OFX em
 * Windows-1252 ("CHARSET:1252"); ler como UTF-8 viraria "Pix enviado AÃ§ougue".
 */
import type { Charset } from './types.ts'

/** Confere se os bytes são UTF-8 válido (sem sequência quebrada nem forma longa). */
export function isValidUtf8(bytes: Uint8Array): boolean {
  let i = 0
  while (i < bytes.length) {
    const b = bytes[i] ?? 0
    let extra: number
    let min: number
    if (b < 0x80) {
      i += 1
      continue
    } else if (b >= 0xc2 && b <= 0xdf) {
      extra = 1
      min = 0x80
    } else if (b >= 0xe0 && b <= 0xef) {
      extra = 2
      min = 0x800
    } else if (b >= 0xf0 && b <= 0xf4) {
      extra = 3
      min = 0x10000
    } else {
      return false
    }
    let code = b & (0xff >> (extra + 2))
    for (let k = 1; k <= extra; k += 1) {
      const next = bytes[i + k]
      if (next === undefined || (next & 0xc0) !== 0x80) return false
      code = (code << 6) | (next & 0x3f)
    }
    if (code < min || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) return false
    i += extra + 1
  }
  return true
}

/** Os primeiros bytes como texto ASCII, para ler o cabeçalho antes de decodificar. */
function asciiHead(bytes: Uint8Array, size = 2048): string {
  let out = ''
  const end = Math.min(bytes.length, size)
  for (let i = 0; i < end; i += 1) {
    const b = bytes[i] ?? 0
    out += b < 0x80 ? String.fromCharCode(b) : '?'
  }
  return out
}

/**
 * Codificação do arquivo: o que o cabeçalho do OFX declara (SGML ou XML) e,
 * sem declaração, UTF-8 se os bytes forem UTF-8 válido, senão Windows-1252.
 * Declaração que contradiz os bytes (diz UTF-8 mas não é) cai no 1252.
 */
export function detectCharset(bytes: Uint8Array): Charset {
  const head = asciiHead(bytes)
  const utf8 = isValidUtf8(bytes)

  const xmlEncoding = /<\?xml[^>]*encoding\s*=\s*["']([^"']+)["']/i.exec(head)?.[1]
  const sgmlEncoding = /^\s*ENCODING:\s*(\S+)/im.exec(head)?.[1]
  const sgmlCharset = /^\s*CHARSET:\s*(\S+)/im.exec(head)?.[1]

  const declared = (xmlEncoding ?? sgmlEncoding ?? '').toLowerCase()
  if (declared === 'utf-8' || declared === 'utf8') return utf8 ? 'utf-8' : 'windows-1252'

  const charset = (sgmlCharset ?? xmlEncoding ?? '').toLowerCase()
  if (/^(1252|windows-1252|cp1252|iso-8859-1|8859-1|latin1|iso8859-1)$/.test(charset)) {
    return 'windows-1252'
  }
  return utf8 ? 'utf-8' : 'windows-1252'
}

/** Tira o BOM do UTF-8, que alguns bancos põem no começo do CSV. */
export function stripBom(text: string): string {
  return text.startsWith('﻿') ? text.slice(1) : text
}
