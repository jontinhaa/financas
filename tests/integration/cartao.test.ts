/**
 * Cartão de crédito pelo adaptador real do app, contra o Supabase local
 * (ADR 0015): configuração do cartão, compra parcelada calculada pelo core,
 * pagamento de fatura como transferência, importação da fatura em OFX e o
 * isolamento entre duas pessoas.
 */
import { beforeAll, describe, expect, it } from 'vitest'

import { createSupabaseLedgerGateway } from '@financas/app-data/ledger/data/supabaseLedgerGateway.ts'
import type { LedgerGateway } from '@financas/app-data/ledger/data/ledgerGateway.ts'
import { buildImportRows } from '@financas/app-data/import/domain/buildImportRows.ts'
import {
  cardStatements,
  installmentSchedule,
  prepareImport,
  summarizeLedger,
} from '../../packages/core/src/index.ts'
import { OFX_CREDIT_CARD } from '../../packages/core/src/import/fixtures.ts'
import { nodePlatform, sha256Hex, utf8Bytes } from '../../packages/core/src/import/testPlatform.ts'
import { createReadyUser, type ReadyUser } from './support.ts'

function value<T>(result: { ok: true; value: T } | { ok: false; error: string }): T {
  if (!result.ok) throw new Error(`esperava sucesso, veio ${result.error}`)
  return result.value
}

const CYCLE = { closingDay: 3, dueDay: 10 }

describe('cartão pelo adaptador real', () => {
  let ana: ReadyUser
  let bia: ReadyUser
  let gateway: LedgerGateway
  let checkingId: string
  let cardId: string

  beforeAll(async () => {
    ana = await createReadyUser('cartao-a')
    bia = await createReadyUser('cartao-b')
    gateway = createSupabaseLedgerGateway(ana.client)
    checkingId = value(
      await gateway.createAccount({
        name: 'Inter',
        kind: 'checking',
        openingBalanceCents: 0,
        card: null,
      }),
    ).id
    cardId = value(
      await gateway.createAccount({
        name: 'Roxo',
        kind: 'credit_card',
        openingBalanceCents: 0,
        card: { ...CYCLE, limitCents: 500000 },
      }),
    ).id
  })

  it('o cartão guarda fechamento, vencimento e limite; conta comum não aceita isso', async () => {
    const accounts = value(await gateway.listAccounts())
    expect(accounts.find((a) => a.id === cardId)?.card).toEqual({ ...CYCLE, limitCents: 500000 })
    expect(accounts.find((a) => a.id === checkingId)?.card).toBeNull()

    expect(
      await gateway.createAccount({
        name: 'Sem dias',
        kind: 'credit_card',
        openingBalanceCents: 0,
        card: null,
      }),
    ).toEqual({ ok: false, error: 'invalid_input' })
  })

  it('compra parcelada: o core calcula, o banco grava uma parcela por fatura', async () => {
    const parcels = installmentSchedule({
      purchasedOn: '2026-12-15',
      totalCents: -100000,
      count: 3,
      cycle: CYCLE,
    })
    const groupId = value(
      await gateway.createInstallmentPurchase({
        accountId: cardId,
        categoryId: null,
        description: 'Geladeira',
        parcels,
      }),
    )
    const saved = value(await gateway.listAccountTransactions([cardId]))
      .filter((t) => t.installment?.groupId === groupId)
      .sort((a, b) => a.occurredOn.localeCompare(b.occurredOn))
    expect(saved.map((t) => [t.installment?.number, t.amountCents, t.occurredOn])).toEqual(
      parcels.map((p) => [p.number, p.amountCents, p.occurredOn]),
    )

    const statements = cardStatements({
      entries: saved,
      cycle: CYCLE,
      openingBalanceCents: 0,
      today: '2026-12-16',
    })
    expect(statements.map((s) => [s.month, s.totalCents])).toEqual([
      ['2027-01', 33334],
      ['2027-02', 33333],
      ['2027-03', 33333],
    ])

    // Parcelado em conta comum: o banco recusa.
    expect(
      await gateway.createInstallmentPurchase({
        accountId: checkingId,
        categoryId: null,
        description: 'X',
        parcels,
      }),
    ).toEqual({ ok: false, error: 'not_found' })

    value(await gateway.deleteInstallmentGroup(groupId))
    expect(
      value(await gateway.listAccountTransactions([cardId])).filter(
        (t) => t.installment?.groupId === groupId,
      ),
    ).toEqual([])
  })

  it('duas linhas que já existem viram uma transferência; valor que não bate não muda nada', async () => {
    const make = async (accountId: string, amountCents: number) =>
      value(
        await gateway.createTransaction({
          accountId,
          categoryId: null,
          amountCents,
          occurredOn: '2026-12-09',
          description: 'Pagamento',
        }),
      )
    const out = await make(checkingId, -7000)
    const into = await make(cardId, 7000)
    const wrong = await make(cardId, 6999)

    expect(await gateway.pairAsTransfer(out.id, wrong.id)).toEqual({
      ok: false,
      error: 'transfer_unbalanced',
    })
    expect(value(await gateway.getTransaction(out.id)).transferId).toBeNull()

    const transferId = value(await gateway.pairAsTransfer(out.id, into.id))
    expect(value(await gateway.getTransaction(out.id)).transferId).toBe(transferId)
    expect(value(await gateway.getTransaction(into.id)).transferId).toBe(transferId)
    // A outra ponta sai junto; o que não bateu continua lá até ser excluído.
    await gateway.deleteTransaction(out.id)
    await gateway.deleteTransaction(wrong.id)
    expect(await gateway.getTransaction(into.id)).toMatchObject({ ok: false })
  })

  it('pagar a fatura é transferência: fora dos gastos, não edita uma ponta só, exclui as duas', async () => {
    const transferId = value(
      await gateway.createTransfer({
        fromAccountId: checkingId,
        toAccountId: cardId,
        amountCents: 12000,
        occurredOn: '2026-12-08',
        description: 'Pagamento da fatura Roxo',
      }),
    )
    const legs = value(await gateway.listAccountTransactions([checkingId, cardId])).filter(
      (t) => t.transferId === transferId,
    )
    expect(legs.map((t) => t.amountCents).sort((a, b) => a - b)).toEqual([-12000, 12000])
    expect(summarizeLedger(legs)).toEqual({ incomeCents: 0, expenseCents: 0, netCents: 0 })

    const out = legs.find((t) => t.amountCents < 0)
    if (out === undefined) throw new Error('perna de saída não encontrada')
    expect(
      await gateway.updateTransaction(out.id, {
        accountId: out.accountId,
        categoryId: null,
        amountCents: -1,
        occurredOn: out.occurredOn,
        description: out.description,
      }),
    ).toEqual({ ok: false, error: 'transfer_unbalanced' })

    value(await gateway.deleteTransaction(out.id))
    expect(
      value(await gateway.listAccountTransactions([checkingId, cardId])).filter(
        (t) => t.transferId === transferId,
      ),
    ).toEqual([])
  })

  it('a fatura em OFX entra no cartão, como pendente de revisão', async () => {
    const result = prepareImport(utf8Bytes(OFX_CREDIT_CARD), nodePlatform)
    if (!result.ok) throw new Error(result.error)
    expect(result.value.statementKind).toBe('credit_card')
    const rows = await buildImportRows(cardId, result.value.rows, [], sha256Hex)
    expect(value(await gateway.importTransactions(cardId, 'ofx', rows))).toMatchObject({
      inserted: 1,
    })
  })

  it('pagamento que veio na fatura vira transferência pela revisão', async () => {
    value(
      await gateway.importTransactions(cardId, 'ofx', [
        {
          occurredOn: '2026-12-09',
          amountCents: 45000,
          description: 'PAGAMENTO RECEBIDO',
          importHash: 'b'.repeat(64),
          categoryId: null,
        },
      ]),
    )
    const imported = value(await gateway.listPendingReview()).find(
      (t) => t.description === 'PAGAMENTO RECEBIDO',
    )
    if (imported === undefined) throw new Error('pagamento importado não encontrado')

    const transferId = value(await gateway.markCardPayment(imported.id, checkingId))
    const legs = value(await gateway.listAccountTransactions([checkingId, cardId])).filter(
      (t) => t.transferId === transferId,
    )
    expect(
      legs
        .map((t) => [t.accountId === cardId, t.amountCents, t.source, t.status])
        .sort((a, b) => Number(a[1]) - Number(b[1])),
    ).toEqual([
      [false, -45000, 'manual', 'confirmed'],
      [true, 45000, 'import', 'confirmed'],
    ])

    // Duas vezes não: já é transferência.
    expect(await gateway.markCardPayment(imported.id, checkingId)).toEqual({
      ok: false,
      error: 'card_payment_mismatch',
    })
  })

  it('outra pessoa não paga, não parcela e não vê nada do cartão', async () => {
    const other = createSupabaseLedgerGateway(bia.client)
    const biaAccount = value(
      await other.createAccount({
        name: 'Bia',
        kind: 'checking',
        openingBalanceCents: 0,
        card: null,
      }),
    ).id
    expect(
      await other.createTransfer({
        fromAccountId: biaAccount,
        toAccountId: cardId,
        amountCents: 100,
        occurredOn: '2026-12-08',
        description: 'X',
      }),
    ).toEqual({ ok: false, error: 'not_found' })
    expect(
      await other.createInstallmentPurchase({
        accountId: cardId,
        categoryId: null,
        description: 'X',
        parcels: [
          { occurredOn: '2026-12-15', amountCents: -100 },
          { occurredOn: '2027-01-15', amountCents: -100 },
        ],
      }),
    ).toEqual({ ok: false, error: 'not_found' })
    expect(value(await other.listAccountTransactions([cardId]))).toEqual([])
  })
})
