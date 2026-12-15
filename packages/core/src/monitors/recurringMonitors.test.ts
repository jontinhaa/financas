import { describe, expect, it } from 'vitest'

import { sha256Hex as sha } from '../import/testPlatform.ts'
import { seriesKeyHash, type StoredSeries } from '../recurring/status.ts'
import { renderAlert, type RenderContext } from './catalog.ts'
import { withSeriesStatus } from './recurringChange.ts'
import { runMonitors } from './runMonitors.ts'
import { ACCOUNT, id, input, rule, tx } from './testing.ts'
import type { MonitorTransaction } from './types.ts'

const USER = id('pessoa')
const boto = rule('recurring_change', { localTime: '08:00' })
const formiga = rule('annual_bill', { localTime: '09:00' })
const morcego = rule('fee_spotted', { localTime: '08:00' })

const charge = (
  on: string,
  cents: number,
  description: string,
  extra: Partial<MonitorTransaction> = {},
) => tx(on, -cents, null, { description, ...extra })

const ctx: RenderContext = {
  money: (c) => `R$ ${String(Math.trunc(c / 100))},${String(Math.abs(c) % 100).padStart(2, '0')}`,
  categoryName: () => 'Categoria',
  transactionLabel: (txId) => (txId === id('ipva-2026') ? 'IPVA' : 'Spotify'),
}

describe('recurring_change (Boto)', () => {
  const spotify = [
    charge('2026-09-05', 2190, 'PG *SPOTIFY'),
    charge('2026-10-05', 2190, 'PG *SPOTIFY'),
    charge('2026-11-05', 2190, 'PG *SPOTIFY'),
    charge('2026-12-05', 2390, 'PG *SPOTIFY'),
  ]
  const now = { date: '2026-12-10', time: '12:00' }

  it('avisa do aumento, com a chave na cobrança nova', async () => {
    const base = input({ now, transactions: spotify, rules: [boto] })
    const [draft, ...rest] = runMonitors(await withSeriesStatus(base, USER, sha))
    expect(rest).toEqual([])
    expect(draft?.dedupeKey).toBe(`rprice:${spotify[3]?.id ?? ''}`)
    expect(draft?.payload).toEqual({
      type: 'recurring_change',
      change: 'price',
      transactionId: spotify[3]?.id,
      previousTransactionId: spotify[2]?.id,
      amountCents: 2390,
      previousAmountCents: 2190,
      nextOn: '2027-01-05',
    })
    const rendered = draft && renderAlert(draft.payload, ctx)
    expect(rendered?.body).toBe(
      'Spotify subiu de R$ 21,90 para R$ 23,90 por mês, R$ 24,00 a mais no ano. Se não compensa mais, dá pra trocar de plano ou cancelar. 🐬',
    )
    expect(rendered?.action).toEqual({ kind: 'recurring' })
  })

  it('série ignorada não avisa', async () => {
    const ignored: StoredSeries = {
      id: id('serie-spotify'),
      seriesKey: await seriesKeyHash(USER, 'spotify', sha),
      cadence: 'monthly',
      status: 'ignored',
      anchorOn: null,
      amountCents: null,
      transactionId: null,
    }
    const base = input({ now, transactions: spotify, rules: [boto], recurringSeries: [ignored] })
    expect(runMonitors(await withSeriesStatus(base, USER, sha))).toEqual([])
    // O hash depende da pessoa: o mesmo registro em outra conta não casa.
    expect(runMonitors(await withSeriesStatus(base, id('outra'), sha))).toHaveLength(1)
  })

  it('aumento antigo (extrato importado agora) não avisa', () => {
    expect(
      runMonitors(
        input({ now: { date: '2027-01-20', time: '12:00' }, transactions: spotify, rules: [boto] }),
      ),
    ).toEqual([])
  })

  it('segunda cobrança de algo novo pergunta se foi teste grátis, até ser marcada', async () => {
    const max = [
      charge('2026-11-03', 2990, 'MAX STREAMING'),
      charge('2026-12-03', 2990, 'MAX STREAMING'),
    ]
    const base = input({ now, transactions: max, rules: [boto] })
    const [draft] = runMonitors(base)
    expect(draft?.dedupeKey).toBe(`rnew:${max[0]?.id ?? ''}`)
    expect(
      draft && renderAlert(draft.payload, { ...ctx, transactionLabel: () => 'Max' }).body,
    ).toBe(
      'Max cobrou R$ 29,90 pela segunda vez, um mês depois da primeira. Se foi teste grátis, cancele antes de 3 de janeiro; se fica, marque como conta fixa no app. 🐬',
    )
    const confirmed: StoredSeries = {
      id: id('serie-max'),
      seriesKey: await seriesKeyHash(USER, 'max streaming', sha),
      cadence: 'monthly',
      status: 'confirmed',
      anchorOn: null,
      amountCents: null,
      transactionId: null,
    }
    expect(
      runMonitors(await withSeriesStatus({ ...base, recurringSeries: [confirmed] }, USER, sha)),
    ).toEqual([])
  })

  it('parcela do cartão sem grupo não vira assinatura', () => {
    const card = id('cartao')
    const parcels = ['2026-10-05', '2026-11-05', '2026-12-05'].map((d, i) =>
      charge(d, 10000 + i * 900, `LOJA AZUL ${String(i + 1).padStart(2, '0')}/10`, {
        accountId: card,
      }),
    )
    expect(
      runMonitors(input({ now, transactions: parcels, rules: [boto], cardAccountIds: [card] })),
    ).toEqual([])
    expect(ACCOUNT).not.toBe(card)
  })
})

describe('annual_bill (Formiga)', () => {
  const ipva: StoredSeries = {
    id: id('serie-ipva'),
    seriesKey: 'a'.repeat(64),
    cadence: 'yearly',
    status: 'confirmed',
    anchorOn: '2026-01-14',
    amountCents: 126000,
    transactionId: id('ipva-2026'),
  }

  it('avisa 30 dias antes, depois da hora, com a chave do vencimento', () => {
    const at = (date: string, time = '09:00') =>
      runMonitors(input({ now: { date, time }, rules: [formiga], recurringSeries: [ipva] }))
    expect(at('2026-12-14')).toEqual([])
    expect(at('2026-12-15', '08:59')).toEqual([])
    const [draft] = at('2026-12-15')
    expect(draft?.dedupeKey).toBe(`annual:${ipva.id}:2027-01-14`)
    expect(draft && renderAlert(draft.payload, ctx).body).toBe(
      'Da última vez, IPVA veio em janeiro: R$ 1260,00. Deve vir lá por 14 de janeiro, então já dá pra separar esse valor. 🐜',
    )
    // No dia seguinte, a mesma chave: o banco guarda uma vez só.
    expect(at('2026-12-20')[0]?.dedupeKey).toBe(draft?.dedupeKey)
  })

  it('âncora antiga anda de ano em ano; série ignorada ou sem âncora não avisa', () => {
    const now = { date: '2027-12-20', time: '10:00' }
    expect(
      runMonitors(input({ now, rules: [formiga], recurringSeries: [ipva] }))[0]?.dedupeKey,
    ).toBe(`annual:${ipva.id}:2028-01-14`)
    expect(
      runMonitors(
        input({
          now,
          rules: [formiga],
          recurringSeries: [
            { ...ipva, status: 'ignored' },
            { ...ipva, id: id('sem-ancora'), anchorOn: null },
          ],
        }),
      ),
    ).toEqual([])
  })

  it('sem o nome do lançamento, fala "uma conta do ano"', () => {
    const [draft] = runMonitors(
      input({
        now: { date: '2026-12-20', time: '10:00' },
        rules: [formiga],
        recurringSeries: [{ ...ipva, transactionId: null }],
      }),
    )
    expect(draft && renderAlert(draft.payload, ctx).body).toMatch(
      /^Da última vez, uma conta do ano veio/,
    )
  })
})

describe('fee_spotted (Morcego)', () => {
  it('avisa tarifa, juros e anuidade recentes; IOF e antigos não', () => {
    const tarifa = charge('2026-12-08', 1290, 'TARIFA PACOTE SERVICOS')
    const juros = charge('2026-12-09', 4500, 'JUROS ROTATIVO')
    const drafts = runMonitors(
      input({
        rules: [morcego],
        transactions: [
          tarifa,
          juros,
          charge('2026-12-09', 350, 'IOF COMPRA INTERNACIONAL'),
          charge('2026-11-01', 1290, 'TARIFA PACOTE SERVICOS'),
          charge('2026-12-09', 3000, 'Padaria Tarifa Zero'),
          tx('2026-12-09', 1290, null, { description: 'ESTORNO TARIFA' }),
        ],
      }),
    )
    expect(drafts.map((d) => d.dedupeKey)).toEqual([`fee:${tarifa.id}`, `fee:${juros.id}`])
    const [first, second] = drafts
    expect(first && renderAlert(first.payload, ctx).body).toBe(
      'Tarifa de R$ 12,90 no dia 08/12. Dá pra pedir estorno no app do banco ou trocar para um pacote mais barato. 🦇',
    )
    expect(second && renderAlert(second.payload, ctx).action).toEqual({ kind: 'xray' })
  })
})
