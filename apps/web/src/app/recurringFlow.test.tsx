/**
 * Contas que voltam e Raio-X (ADR 0027) pela interface, com os gateways
 * falsos: conferir uma série (conta fixa, ignorar, desfazer), a conta do ano
 * com a âncora, o Raio-X do ano com o plano de saída e o aviso do Boto. As
 * datas saem de hoje, para o teste não depender do dia em que roda.
 */
import { addDays, toLocalDate } from '@financas/core'
import { screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { PATHS } from '@financas/app-data/auth/domain/authStep.ts'
import { FakeLedgerGateway } from '@financas/app-data/testing/fakeLedgerGateway.ts'
import { renderSignedIn } from '../test/renderApp.tsx'

// Intl usa espaço não separável entre "R$" e o número.
const brl = (text: string) =>
  new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '\\s'))

const LOAD = { timeout: 3000 }

/** Spotify todo mês há 4 meses, com aumento na última, e um salário antigo. */
function withSpotify() {
  const ledger = new FakeLedgerGateway()
  const bank = ledger.addAccount({ name: 'Inter' })
  const today = toLocalDate(new Date())
  ledger.addTransaction({
    accountId: bank.id,
    categoryId: ledger.category('Salário').id,
    amountCents: 500000,
    occurredOn: addDays(today, -130),
    description: 'Salário',
  })
  const charges = [
    [-90, 2190],
    [-60, 2190],
    [-30, 2190],
    [0, 2390],
  ] as const
  for (const [back, cents] of charges) {
    ledger.addTransaction({
      accountId: bank.id,
      amountCents: -cents,
      occurredOn: addDays(today, back),
      description: 'PG *SPOTIFY',
    })
  }
  return { ledger, bank, today }
}

describe('contas que voltam', () => {
  it('mostra a série com o aumento, marca como conta fixa e desfaz', async () => {
    const { ledger } = withSpotify()
    const { user } = renderSignedIn(PATHS.recurring, ledger)

    const heading = await screen.findByRole('heading', { name: 'Para conferir · 1' }, LOAD)
    const card = heading.closest<HTMLElement>('[aria-labelledby]')
    if (card === null) throw new Error('o cartão "Para conferir" sumiu')
    const review = within(card)
    expect(review.getByText('PG *SPOTIFY')).toBeInTheDocument()
    expect(review.getByText(brl('Subiu R$ 2,00'))).toBeInTheDocument()

    await user.click(review.getByRole('button', { name: 'É conta fixa: PG *SPOTIFY' }))
    expect(await screen.findByText('PG *SPOTIFY entrou nas fixas do mês.')).toBeInTheDocument()
    expect(
      await screen.findByRole('heading', { name: brl('Fixas do mês · R$ 21,90 por mês') }),
    ).toBeInTheDocument()
    // O banco recebe só o hash da chave, nunca o texto.
    expect(ledger.seriesDecisions).toEqual([
      expect.objectContaining({
        seriesKey: FakeLedgerGateway.seriesHash('spotify'),
        cadence: 'monthly',
        status: 'confirmed',
        anchorOn: null,
      }),
    ])

    await user.click(screen.getByRole('button', { name: 'Desfazer' }))
    expect(await screen.findByText('Desfeito: a conta voltou para conferir.')).toBeInTheDocument()
    expect(await screen.findByRole('heading', { name: 'Para conferir · 1' })).toBeInTheDocument()
    expect(ledger.seriesDecisions).toEqual([])
  })

  it('ignorar tira da lista e grava a decisão', async () => {
    const { ledger } = withSpotify()
    const { user } = renderSignedIn(PATHS.recurring, ledger)

    await user.click(await screen.findByRole('button', { name: 'Ignorar: PG *SPOTIFY' }, LOAD))
    expect(await screen.findByText(/PG \*SPOTIFY não aparece mais aqui/)).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: /Para conferir/ })).toBeNull()
    expect(ledger.seriesDecisions[0]?.status).toBe('ignored')
  })

  it('com pouco histórico, pede extratos antigos', async () => {
    const ledger = new FakeLedgerGateway()
    const bank = ledger.addAccount({ name: 'Inter' })
    ledger.addTransaction({
      accountId: bank.id,
      amountCents: -1000,
      occurredOn: toLocalDate(new Date()),
      description: 'Padaria',
    })
    renderSignedIn(PATHS.recurring, ledger)

    expect(
      await screen.findByText(/Preciso de pelo menos 3 meses de lançamentos/, undefined, LOAD),
    ).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Importar extrato' })).toHaveAttribute(
      'href',
      PATHS.importStatement,
    )
  })

  it('a conta do ano confirmada guarda a âncora e entra na reserva', async () => {
    const { ledger, bank, today } = withSpotify()
    const ipva = ledger.addTransaction({
      accountId: bank.id,
      amountCents: -126000,
      occurredOn: addDays(today, -120),
      description: 'DETRAN PA IPVA',
    })
    const { user } = renderSignedIn(PATHS.recurring, ledger)

    await user.click(
      await screen.findByRole('button', { name: 'É conta fixa: DETRAN PA IPVA' }, LOAD),
    )
    expect(await screen.findByText(/DETRAN PA IPVA entrou nas contas do ano/)).toBeInTheDocument()
    expect(await screen.findByRole('heading', { name: /^Contas do ano · R\$/ })).toBeInTheDocument()
    expect(ledger.seriesDecisions).toEqual([
      expect.objectContaining({
        cadence: 'yearly',
        status: 'confirmed',
        anchorOn: ipva.occurredOn,
        amountCents: 126000,
        transactionId: ipva.id,
      }),
    ])
  })

  it('o aviso do Boto leva para as contas que voltam', async () => {
    const { ledger } = withSpotify()
    const [, , third, last] = ledger.transactions.filter((t) => t.description === 'PG *SPOTIFY')
    ledger.addAlert({
      monitorKey: 'recurring_change',
      payload: {
        type: 'recurring_change',
        change: 'price',
        transactionId: last?.id,
        previousTransactionId: third?.id,
        amountCents: 2390,
        previousAmountCents: 2190,
        nextOn: addDays(toLocalDate(new Date()), 30),
      },
    })
    renderSignedIn(PATHS.alerts, ledger)

    expect(
      await screen.findByText(
        brl('PG *SPOTIFY subiu de R$ 21,90 para R$ 23,90 por mês'),
        undefined,
        LOAD,
      ),
    ).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Ver contas que voltam' })).toHaveAttribute(
      'href',
      PATHS.recurring,
    )
  })
})

describe('raio-x', () => {
  it('soma o ano por tipo, dá a dica e monta o plano de saída', async () => {
    const ledger = new FakeLedgerGateway()
    const bank = ledger.addAccount({ name: 'Inter' })
    const today = toLocalDate(new Date())
    for (const [cents, description] of [
      [24000, 'ANUIDADE CARTAO'],
      [1290, 'TARIFA PACOTE'],
      [4500, 'JUROS ROTATIVO'],
      [5000, 'Mercado'],
    ] as const) {
      ledger.addTransaction({
        accountId: bank.id,
        amountCents: -cents,
        occurredOn: today,
        description,
      })
    }
    const { user } = renderSignedIn(PATHS.xray, ledger)

    expect(
      await screen.findByText(
        brl(`R$ 297,90 foram embora em ${today.slice(0, 4)}`),
        undefined,
        LOAD,
      ),
    ).toBeInTheDocument()
    expect(screen.getByText(brl('R$ 240,00 · 1 cobrança'))).toBeInTheDocument()
    expect(screen.getByText(/Vale pedir isenção da anuidade/)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Este mês' }))
    expect(screen.getByRole('button', { name: 'Este mês' })).toHaveAttribute('aria-pressed', 'true')

    await user.click(screen.getByRole('button', { name: 'Montar plano' }))
    await user.type(screen.getByLabelText('Quanto você deve'), '1000')
    await user.type(screen.getByLabelText(/^Juros ao mês/), '12')
    await user.type(screen.getByLabelText('Quanto dá pra pagar por mês'), '100')
    await user.click(screen.getByRole('button', { name: 'Calcular' }))
    expect(
      await screen.findByText(brl('os juros de R$ 120,00 ganham da parcela')),
    ).toBeInTheDocument()

    await user.clear(screen.getByLabelText('Quanto dá pra pagar por mês'))
    await user.type(screen.getByLabelText('Quanto dá pra pagar por mês'), '600')
    await user.click(screen.getByRole('button', { name: 'Calcular' }))
    expect(await screen.findByText(/tudo acaba em cerca de 2 meses/)).toBeInTheDocument()
  })

  it('taxa fora do formato não calcula', async () => {
    const ledger = new FakeLedgerGateway()
    ledger.addAccount({ name: 'Inter' })
    const { user } = renderSignedIn(PATHS.xray, ledger)

    await user.click(await screen.findByRole('button', { name: 'Montar plano' }, LOAD))
    await user.type(screen.getByLabelText('Quanto você deve'), '1000')
    await user.type(screen.getByLabelText(/^Juros ao mês/), 'doze')
    await user.type(screen.getByLabelText('Quanto dá pra pagar por mês'), '100')
    await user.click(screen.getByRole('button', { name: 'Calcular' }))
    expect(await screen.findByText('Use a taxa ao mês, por exemplo 12,99.')).toBeInTheDocument()
    expect(screen.getByText(/Nenhum juro, multa ou tarifa/)).toBeInTheDocument()
  })
})
