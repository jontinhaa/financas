import { assertEquals } from '../_shared/testing.ts'
import { decodeCallback, encodeCallback, fromShortId, shortId } from './callback.ts'

const TX = '4f2c71a2-6a5e-4d92-9b1f-5e6f708192a3'
const CAT = '503d82b3-7b6f-4ea3-8c20-6f708192a3b4'

Deno.test('uuid vai e volta em 22 caracteres base64url', () => {
  for (const id of [
    TX,
    CAT,
    '00000000-0000-4000-8000-000000000000',
    'ffffffff-ffff-4fff-bfff-ffffffffffff',
  ]) {
    const short = shortId(id)
    assertEquals(short.length, 22)
    assertEquals(/^[A-Za-z0-9_-]+$/.test(short), true)
    assertEquals(fromShortId(short), id)
  }
})

Deno.test('o maior callback cabe nos 64 bytes do Telegram', () => {
  const data = encodeCallback({ mode: 'r', action: 'k', transactionId: TX, categoryId: CAT })
  assertEquals(new TextEncoder().encode(data).length <= 64, true)
  assertEquals(decodeCallback(data), { mode: 'r', action: 'k', transactionId: TX, categoryId: CAT })
})

Deno.test('ida e volta de cada ação permitida', () => {
  for (const [mode, action] of [
    ['p', 'c'],
    ['p', 'e'],
    ['p', 'b'],
    ['p', 'u'],
    ['r', 'c'],
    ['r', 'e'],
    ['r', 's'],
  ] as const) {
    const cb = { mode, action, transactionId: TX, categoryId: null }
    assertEquals(decodeCallback(encodeCallback(cb)), cb)
  }
})

Deno.test('callback forjado ou quebrado vira null', () => {
  const tx = shortId(TX)
  const cat = shortId(CAT)
  for (const data of [
    undefined,
    '',
    'pc',
    `xc:${tx}`,
    `pz:${tx}`,
    // desfazer não existe na revisão, nem pular no cartão
    `ru:${tx}`,
    `ps:${tx}`,
    // "k" precisa da categoria; os outros não aceitam
    `pk:${tx}`,
    `pc:${tx}:${cat}`,
    `pc:${tx}:${cat}:${cat}`,
    `pc:${tx.slice(1)}`,
    `pc:${tx.slice(0, 21)}!`,
    `pc:${TX}`,
    'a'.repeat(65),
  ]) {
    assertEquals(decodeCallback(data), null, `recusa ${String(data)}`)
  }
})
