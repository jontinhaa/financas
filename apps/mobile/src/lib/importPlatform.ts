import type { ImportPlatform } from '@financas/core'

/** Bytes 0x80 a 0x9F do Windows-1252; o resto coincide com o Unicode. */
const HIGH =
  '\u20ac\u0081\u201a\u0192\u201e\u2026\u2020\u2021\u02c6\u2030\u0160\u2039\u0152\u008d\u017d\u008f' +
  '\u0090\u2018\u2019\u201c\u201d\u2022\u2013\u2014\u02dc\u2122\u0161\u203a\u0153\u009d\u017e\u0178'

/** O TextDecoder do Hermes só garante UTF-8; extrato de banco ainda vem em Windows-1252. */
export const nativeImportPlatform: ImportPlatform = {
  decode: (bytes, charset) => {
    if (charset === 'utf-8') return new TextDecoder('utf-8').decode(bytes)
    const parts: string[] = []
    for (let start = 0; start < bytes.length; start += 4096) {
      let text = ''
      for (const byte of bytes.subarray(start, start + 4096)) {
        text += byte >= 0x80 && byte <= 0x9f ? (HIGH[byte - 0x80] ?? '') : String.fromCharCode(byte)
      }
      parts.push(text)
    }
    return parts.join('')
  },
}
