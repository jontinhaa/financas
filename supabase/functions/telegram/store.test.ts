import { assertEquals } from '../_shared/testing.ts'
import { cardSnapshotSchema } from './store.ts'

// md5('')::uuid no Postgres: versão "b" e variante "e". É o formato do grupo de
// parcelas que a fatura automática do Inter grava, e z.uuid() recusava.
const MD5_GROUP = 'd41d8cd9-8f00-b204-e980-0998ecf8427e'

const card = {
  id: '4f2c71a2-6a5e-4d92-9b1f-5e6f708192a3',
  name: 'Cartão',
  closingDay: 25,
  dueDay: 1,
  limitCents: null,
  openingBalanceCents: 0,
  entries: [
    {
      occurredOn: '2026-12-10',
      amountCents: -1000,
      transferId: null,
      installmentGroupId: MD5_GROUP,
      installmentNumber: 1,
      installmentCount: 3,
      description: 'Loja (parcela 1 de 3)',
    },
  ],
}

Deno.test('retrato do cartão aceita o grupo de parcelas vindo de md5', () => {
  const [parsed] = cardSnapshotSchema.parse([card])
  assertEquals(parsed?.entries[0]?.installmentGroupId, MD5_GROUP)
})

Deno.test('retrato do cartão ainda recusa grupo que não é id', () => {
  const entry = { ...card.entries[0], installmentGroupId: 'não é id' }
  assertEquals(cardSnapshotSchema.safeParse([{ ...card, entries: [entry] }]).success, false)
})
