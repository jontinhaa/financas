/**
 * Antes de comprar (ADR 0026) pela interface, com os gateways falsos: o
 * "Cabe no bolso?" no cartão, a geladeira (guardar, desistir, desfazer,
 * ver se cabe) e o lembrete da Preguiça na tela de avisos. As datas saem de
 * hoje, para o teste não depender do dia em que roda.
 */
import { currentMonth, shiftMonth, toLocalDate } from '@financas/core'
import { screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { PATHS } from '@financas/app-data/auth/domain/authStep.ts'
import { FakeLedgerGateway } from '@financas/app-data/testing/fakeLedgerGateway.ts'
import { renderSignedIn } from '../test/renderApp.tsx'

// Intl usa espaço não separável entre "R$" e o número.
const brl = (text: string) =>
  new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '\\s'))

const LOAD = { timeout: 3000 }

/** Conta com salário de R$ 5.000 nos 3 meses de histórico e um cartão Nubank. */
function withHistory() {
  const ledger = new FakeLedgerGateway()
  const bank = ledger.addAccount({ name: 'Inter' })
  const card = ledger.addAccount({
    name: 'Nubank',
    kind: 'credit_card',
    card: { closingDay: 3, dueDay: 10, limitCents: 1_000_000 },
  })
  const month = currentMonth(new Date())
  for (const back of [3, 2, 1]) {
    ledger.addTransaction({
      accountId: bank.id,
      categoryId: ledger.category('Salário').id,
      amountCents: 500000,
      occurredOn: `${shiftMonth(month, -back)}-05`,
      description: 'Salário',
    })
  }
  return { ledger, bank, card }
}

describe('antes de comprar', () => {
  it('simula a compra parcelada no cartão sem gravar nada', async () => {
    const { ledger } = withHistory()
    const before = ledger.transactions.length
    const { user } = renderSignedIn(PATHS.beforeBuying, ledger)

    await screen.findByRole('heading', { level: 2, name: 'Cabe no bolso?' }, LOAD)
    await user.type(screen.getByLabelText('Valor total'), '1200')
    await user.clear(screen.getByLabelText(/^Parcelas/))
    await user.type(screen.getByLabelText(/^Parcelas/), '3')
    await user.click(screen.getByRole('button', { name: 'Simular' }))

    const result = within(await screen.findByRole('region', { name: 'Resultado da simulação' }))
    expect(
      result.getByText(
        brl('A compra de R$ 1.200,00 em 3x de R$ 400,00 no Nubank: cabe com folga.'),
      ),
    ).toBeInTheDocument()
    expect(result.getAllByRole('row')).toHaveLength(4)
    expect(ledger.transactions.length).toBe(before)
  })

  it('valida o valor e as parcelas antes de simular', async () => {
    const { ledger } = withHistory()
    const { user } = renderSignedIn(PATHS.beforeBuying, ledger)

    await screen.findByRole('heading', { level: 2, name: 'Cabe no bolso?' }, LOAD)
    await user.clear(screen.getByLabelText(/^Parcelas/))
    await user.type(screen.getByLabelText(/^Parcelas/), '49')
    await user.click(screen.getByRole('button', { name: 'Simular' }))

    expect(await screen.findByText('Informe o valor.')).toBeInTheDocument()
    expect(screen.getByText('Use de 1 a 48 parcelas.')).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Resultado da simulação' })).toBeNull()
  })

  it('guarda na geladeira, desiste (placar) e desfaz', async () => {
    const { ledger } = withHistory()
    const { user } = renderSignedIn(PATHS.beforeBuying, ledger)

    await screen.findByRole('heading', { level: 2, name: 'Geladeira de desejos' }, LOAD)
    await user.type(screen.getByLabelText('O que é'), 'fone')
    await user.type(screen.getByLabelText('Quanto custa'), '300')
    await user.click(screen.getByRole('button', { name: 'Guardar' }))

    expect(await screen.findByText(/Guardei fone de R\$\s300,00 na geladeira/)).toBeInTheDocument()
    expect(ledger.wishes).toHaveLength(1)
    expect(ledger.wishes[0]?.amountCents).toBe(30000)

    await user.click(await screen.findByRole('button', { name: /^Desisti: fone/ }))
    expect(
      await screen.findByText(/Desejo esfriou: R\$\s300,00 ficam com você/),
    ).toBeInTheDocument()
    expect(ledger.wishes[0]?.status).toBe('gave_up')
    const year = toLocalDate(new Date()).slice(0, 4)
    expect(
      await screen.findByText(new RegExp(`Placar de ${year}: 1 desejo esfriou`)),
    ).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /^Desfazer: fone/ }))
    expect(await screen.findByText('fone voltou para a geladeira.')).toBeInTheDocument()
    expect(ledger.wishes[0]?.status).toBe('still_want')
    expect(ledger.wishes[0]?.decidedOn).toBeNull()
  })

  it('"Ver se cabe" leva o desejo para o simulador', async () => {
    const { ledger, card } = withHistory()
    ledger.addWish({ title: 'tênis', amountCents: 45000, installmentCount: 3, accountId: card.id })
    const { user } = renderSignedIn(PATHS.beforeBuying, ledger)

    await user.click(await screen.findByRole('button', { name: /^Ver se cabe: tênis/ }, LOAD))
    expect(await screen.findByText('Simulando:')).toBeInTheDocument()
    expect(screen.getByLabelText('Valor total')).toHaveValue('450,00')
    expect(screen.getByLabelText(/^Parcelas/)).toHaveValue('3')
    await user.click(screen.getByRole('button', { name: 'Simular' }))
    const result = within(await screen.findByRole('region', { name: 'Resultado da simulação' }))
    expect(result.getByText(/^Tênis de R\$\s450,00 em 3x/)).toBeInTheDocument()
  })

  it('o lembrete da Preguiça mostra o nome do desejo e leva à geladeira', async () => {
    const { ledger } = withHistory()
    const wish = ledger.addWish({ title: 'fone', amountCents: 30000 })
    ledger.addAlert({
      monitorKey: 'wish_check',
      payload: {
        type: 'wish_check',
        wishId: wish.id,
        amountCents: 30000,
        remindOn: wish.remindOn,
      },
    })
    renderSignedIn(PATHS.alerts, ledger)

    expect(
      await screen.findByText(/Fone de R\$\s300,00 está esperando a sua decisão/, undefined, LOAD),
    ).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Ver a geladeira' })).toHaveAttribute(
      'href',
      PATHS.beforeBuying,
    )
  })
})
