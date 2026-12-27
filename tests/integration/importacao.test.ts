/**
 * Importação de extrato pelo adaptador real do app, contra o Supabase local:
 * o arquivo passa pelo core (parser, hash, sugestão), a gravação pela RPC
 * import_transactions. Confere a idempotência, a revisão que aprende, o "é o
 * mesmo", as tags e o isolamento entre duas pessoas.
 */
import { beforeAll, describe, expect, it } from 'vitest'

import { createSupabaseLedgerGateway } from '@financas/app-data/ledger/data/supabaseLedgerGateway.ts'
import type { LedgerGateway } from '@financas/app-data/ledger/data/ledgerGateway.ts'
import {
  buildImportRows,
  suggestionsFor,
} from '@financas/app-data/import/domain/buildImportRows.ts'
import { prepareImport, ruleKeyOf, type PreparedImport } from '../../packages/core/src/index.ts'
import { CSV_INTER, OFX_ITAU_SGML } from '../../packages/core/src/import/fixtures.ts'
import {
  latin1Bytes,
  nodePlatform,
  sha256Hex,
  utf8Bytes,
} from '../../packages/core/src/import/testPlatform.ts'
import { createReadyUser, type ReadyUser } from './support.ts'

function value<T>(result: { ok: true; value: T } | { ok: false; error: string }): T {
  if (!result.ok) throw new Error(`esperava sucesso, veio ${result.error}`)
  return result.value
}

function prepared(bytes: Uint8Array): PreparedImport {
  const result = prepareImport(bytes, nodePlatform)
  if (!result.ok) throw new Error(result.error)
  return result.value
}

describe('importação pelo adaptador real', () => {
  let ana: ReadyUser
  let bia: ReadyUser
  let gateway: LedgerGateway
  let accountId: string

  beforeAll(async () => {
    ana = await createReadyUser('importacao-a')
    bia = await createReadyUser('importacao-b')
    gateway = createSupabaseLedgerGateway(ana.client)
    accountId = value(
      await gateway.createAccount({
        name: 'Inter',
        kind: 'checking',
        openingBalanceCents: 0,
        card: null,
      }),
    ).id
  })

  it('importa o CSV, reimportar não duplica e a importação aparece no histórico', async () => {
    const csv = prepared(utf8Bytes(CSV_INTER))
    const rows = await buildImportRows(accountId, csv.rows, [], sha256Hex)

    const first = value(await gateway.importTransactions(accountId, csv.format, rows))
    expect(first).toMatchObject({ inserted: 4, existing: 0 })
    expect(first.importId).not.toBeNull()

    const again = value(await gateway.importTransactions(accountId, csv.format, rows))
    expect(again).toEqual({ importId: null, inserted: 0, existing: 4 })

    const history = value(await gateway.listImports())
    expect(history).toHaveLength(1)
    expect(history[0]).toMatchObject({
      accountId,
      format: 'csv_inter',
      firstDate: '2026-11-04',
      lastDate: '2026-11-21',
      rowsTotal: 4,
      rowsInserted: 4,
    })

    const pending = value(await gateway.listPendingReview())
    expect(pending).toHaveLength(4)
    expect(pending.every((t) => t.source === 'import' && t.importId === first.importId)).toBe(true)
    expect(value(await gateway.countPendingReview())).toBe(4)
  })

  it('OFX do Itaú em 1252 com dois cafés iguais no mesmo dia: entram os dois', async () => {
    const itau = value(
      await gateway.createAccount({
        name: 'Itaú',
        kind: 'checking',
        openingBalanceCents: 0,
        card: null,
      }),
    ).id
    const ofx = prepared(latin1Bytes(OFX_ITAU_SGML))
    const rows = await buildImportRows(itau, ofx.rows, [], sha256Hex)
    const outcome = value(await gateway.importTransactions(itau, 'ofx', rows))
    expect(outcome.inserted).toBe(5)
    const month = value(await gateway.listMonthTransactions('2026-11'))
    expect(month.filter((t) => t.description === 'CAFÉ DA PRAÇA')).toHaveLength(2)
    expect(month.some((t) => t.description === 'PADARIA SÃO JOSÉ')).toBe(true)
  })

  it('confirmar ensina a regra, e a próxima importação já vem com a categoria', async () => {
    const categories = value(await gateway.listCategories())
    const market = categories.find((c) => c.name === 'Mercado')
    if (market === undefined) throw new Error('categoria Mercado faltando')
    const pending = value(await gateway.listPendingReview())
    const purchase = pending.find((t) => t.description.includes('Mercado Bom Preço'))
    if (purchase === undefined) throw new Error('compra no mercado não importada')

    const confirmed = value(
      await gateway.confirmReview([
        { id: purchase.id, categoryId: market.id, pattern: ruleKeyOf(purchase.description) },
      ]),
    )
    expect(confirmed).toBe(1)
    const rules = value(await gateway.listRules())
    expect(rules).toMatchObject([{ pattern: 'mercado bom preco', categoryId: market.id, hits: 1 }])

    const next = prepared(
      utf8Bytes('data;descrição;valor\n25/11/2026;Compra no debito Mercado Bom Preço;-50,00\n'),
    )
    const suggestions = suggestionsFor(next.rows, rules, categories)
    expect(suggestions).toEqual([market.id])
    const rows = await buildImportRows(accountId, next.rows, suggestions, sha256Hex)
    value(await gateway.importTransactions(accountId, next.format, rows))
    const fresh = value(await gateway.listPendingReview()).find(
      (t) => t.occurredOn === '2026-11-25',
    )
    expect(fresh?.categoryId).toBe(market.id)
  })

  it('"é o mesmo" junta o manual ao importado e leva as tags', async () => {
    const tag = value(await gateway.createTag('trabalho'))
    expect(await gateway.createTag('Trabalho')).toEqual({ ok: false, error: 'duplicate_tag' })

    const manual = value(
      await gateway.createTransaction({
        accountId,
        categoryId: null,
        amountCents: -3250,
        occurredOn: '2026-11-03',
        description: 'almoço',
      }),
    )
    value(await gateway.setTransactionTags(manual.id, [tag.id]))
    const imported = value(await gateway.listPendingReview()).find((t) => t.amountCents === -3250)
    if (imported === undefined) throw new Error('almoço importado faltando')

    const candidates = value(
      await gateway.listManualTransactions([accountId], '2026-10-31', '2026-11-30'),
    )
    expect(candidates.map((t) => t.id)).toEqual([manual.id])

    // Sem categoria escolhida e manual sem categoria: junta, mas não confirma.
    expect(value(await gateway.mergeDuplicate(imported.id, manual.id, null))).toBe(false)
    const after = value(await gateway.getTransaction(imported.id))
    expect(after.tagIds).toEqual([tag.id])
    expect(after.bankDescription).toBe(imported.description)
    expect(await gateway.getTransaction(manual.id)).toEqual({ ok: false, error: 'not_found' })

    expect(await gateway.mergeDuplicate(imported.id, imported.id, null)).toEqual({
      ok: false,
      error: 'merge_mismatch',
    })
    expect(
      await gateway.setTransactionTags(
        imported.id,
        Array.from({ length: 11 }, () => tag.id),
      ),
    ).toEqual({ ok: false, error: 'too_many_tags' })
  })

  it('outra pessoa não importa na conta alheia nem vê nada da importação', async () => {
    const other = createSupabaseLedgerGateway(bia.client)
    const csv = prepared(utf8Bytes(CSV_INTER))
    const rows = await buildImportRows(accountId, csv.rows, [], sha256Hex)
    expect(await other.importTransactions(accountId, csv.format, rows)).toEqual({
      ok: false,
      error: 'not_found',
    })
    expect(value(await other.listImports())).toEqual([])
    expect(value(await other.listRules())).toEqual([])
    expect(value(await other.listTags())).toEqual([])
    expect(value(await other.countPendingReview())).toBe(0)
  })

  it('fatura de cartão em CSV é recusada com o motivo (só OFX, ADR 0015)', async () => {
    const card = value(
      await gateway.createAccount({
        name: 'Cartão',
        kind: 'credit_card',
        openingBalanceCents: 0,
        card: { closingDay: 3, dueDay: 10, limitCents: null },
      }),
    ).id
    const csv = prepared(utf8Bytes(CSV_INTER))
    const rows = await buildImportRows(card, csv.rows, [], sha256Hex)
    expect(await gateway.importTransactions(card, csv.format, rows)).toEqual({
      ok: false,
      error: 'credit_card_import',
    })
  })

  it('desfazer apaga só os lançamentos daquela importação', async () => {
    const before = value(await gateway.listAllAmounts('2199-12-31')).length
    const csv = prepared(utf8Bytes('data;descrição;valor\n28/11/2026;Feira;-12,00\n'))
    const rows = await buildImportRows(accountId, csv.rows, [], sha256Hex)
    const outcome = value(await gateway.importTransactions(accountId, csv.format, rows))
    expect(value(await gateway.listAllAmounts('2199-12-31'))).toHaveLength(before + 1)

    value(await gateway.deleteImport(outcome.importId ?? ''))
    expect(value(await gateway.listAllAmounts('2199-12-31'))).toHaveLength(before)
  })
})
