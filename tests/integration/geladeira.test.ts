/**
 * Geladeira de desejos contra o Supabase local (ADR 0026): guardar, decidir e
 * desfazer pelo adaptador real do app, com os grants por coluna e o trigger da
 * data da decisão. Outra pessoa não vê nem mexe.
 */
import { beforeAll, describe, expect, it } from 'vitest'

import type { LedgerGateway } from '../../apps/web/src/features/ledger/data/ledgerGateway.ts'
import { createSupabaseLedgerGateway } from '../../apps/web/src/features/ledger/data/supabaseLedgerGateway.ts'
import { addDays, toLocalDate } from '../../packages/core/src/index.ts'
import { createReadyUser, type ReadyUser } from './support.ts'

function value<T>(result: { ok: true; value: T } | { ok: false; error: string }): T {
  if (!result.ok) throw new Error(`esperava sucesso, veio ${result.error}`)
  return result.value
}

describe('geladeira pelo adaptador real', () => {
  let ana: ReadyUser
  let bia: ReadyUser
  let gateway: LedgerGateway

  beforeAll(async () => {
    ana = await createReadyUser('geladeira-a')
    bia = await createReadyUser('geladeira-b')
    gateway = createSupabaseLedgerGateway(ana.client)
  })

  it('guarda com a pergunta em 7 dias, decide e desfaz', async () => {
    const wish = value(
      await gateway.createWish({
        title: 'Fone fictício',
        amountCents: 30000,
        installmentCount: null,
        accountId: null,
      }),
    )
    // O banco marca o dia em Belém; o teste aceita a virada do dia em UTC.
    const today = toLocalDate(new Date())
    expect([addDays(today, 6), addDays(today, 7), addDays(today, 8)]).toContain(wish.remindOn)
    expect(wish.status).toBe('waiting')
    expect(wish.decidedOn).toBeNull()

    value(await gateway.setWishStatus(wish.id, 'gave_up'))
    const decided = value(await gateway.listWishes()).find((w) => w.id === wish.id)
    expect(decided?.status).toBe('gave_up')
    expect(decided?.decidedOn).not.toBeNull()

    value(await gateway.setWishStatus(wish.id, 'still_want'))
    const reopened = value(await gateway.listWishes()).find((w) => w.id === wish.id)
    expect(reopened?.status).toBe('still_want')
    expect(reopened?.decidedOn).toBeNull()
  })

  it('o banco recusa nome vazio e valor zero', async () => {
    const empty = await gateway.createWish({
      title: '   ',
      amountCents: 1000,
      installmentCount: null,
      accountId: null,
    })
    expect(empty.ok).toBe(false)
    const zero = await gateway.createWish({
      title: 'Nada',
      amountCents: 0,
      installmentCount: null,
      accountId: null,
    })
    expect(zero.ok).toBe(false)
  })

  it('outra pessoa não vê, não decide e não apaga', async () => {
    const wish = value(
      await gateway.createWish({
        title: 'Tênis fictício',
        amountCents: 45000,
        installmentCount: 3,
        accountId: null,
      }),
    )
    const other = createSupabaseLedgerGateway(bia.client)
    expect(value(await other.listWishes())).toEqual([])
    expect(await other.setWishStatus(wish.id, 'bought')).toEqual({ ok: false, error: 'not_found' })
    expect(await other.deleteWish(wish.id)).toEqual({ ok: false, error: 'not_found' })
    const mine = value(await gateway.listWishes()).find((w) => w.id === wish.id)
    expect(mine?.status).toBe('waiting')

    value(await gateway.deleteWish(wish.id))
    expect(value(await gateway.listWishes()).some((w) => w.id === wish.id)).toBe(false)
  })
})
