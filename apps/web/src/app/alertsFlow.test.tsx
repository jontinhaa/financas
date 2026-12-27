/**
 * Avisos dos vigias pela interface (ADR 0009), com os gateways falsos: o sino
 * com o número, o cartão do Início, a caixa de avisos (texto do personagem,
 * marcar como lido, dispensar) e o liga/desliga nos Ajustes.
 */
import { screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { PATHS } from '@financas/app-data/auth/domain/authStep.ts'
import { currentMonth } from '@financas/core'
import { FakeLedgerGateway } from '@financas/app-data/testing/fakeLedgerGateway.ts'
import { renderSignedIn } from '../test/renderApp.tsx'

const LOAD = { timeout: 3000 }

/** Intl usa espaço não separável entre "R$" e o número. */
const loose = (text: string) =>
  new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '\\s'))

function withAlerts() {
  const ledger = new FakeLedgerGateway()
  const bank = ledger.addAccount({ name: 'Inter' })
  const charge = (occurredOn: string) =>
    ledger.addTransaction({
      accountId: bank.id,
      categoryId: null,
      amountCents: -5590,
      occurredOn,
      description: 'Netflix',
    })
  const first = charge('2026-12-03')
  const second = charge('2026-12-04')
  ledger.addAlert({
    monitorKey: 'duplicate_charge',
    payload: {
      type: 'duplicate_charge',
      accountId: bank.id,
      amountCents: 5590,
      transactions: [
        { id: first.id, occurredOn: '2026-12-03' },
        { id: second.id, occurredOn: '2026-12-04' },
      ],
    },
  })
  // O aviso de teto mostra os números de agora (ADR 0053): o gasto tem de existir.
  const month = currentMonth(new Date())
  ledger.addTransaction({
    accountId: bank.id,
    categoryId: ledger.category('Mercado').id,
    amountCents: -68000,
    occurredOn: `${month}-01`,
    description: 'Compra do mês',
  })
  ledger.budgets.push({ categoryId: ledger.category('Mercado').id, month, plannedCents: 80000 })
  ledger.addAlert({
    monitorKey: 'budget_threshold',
    payload: {
      type: 'budget_threshold',
      categoryId: ledger.category('Mercado').id,
      month,
      level: 80,
      plannedCents: 80000,
      spentCents: 68000,
    },
  })
  // Fora do formato: fica de fora da lista, mas conta como não lido até a visita.
  ledger.addAlert({ monitorKey: 'trends', payload: { type: 'trends' } })
  return { ledger, first, second }
}

describe('avisos dos vigias', () => {
  it('o sino e o Início mostram os novos; a caixa mostra a fala e marca como lido', async () => {
    const { ledger } = withAlerts()
    const { user } = renderSignedIn(PATHS.home, ledger)

    const bell = await screen.findByRole('link', { name: 'Avisos, 3 novos' }, LOAD)
    const card = within(await screen.findByRole('region', { name: /Avisos novos/ }, LOAD))
    expect(card.getByText('Os vigias viram 3 coisas nos seus lançamentos.')).toBeInTheDocument()

    await user.click(bell)
    expect(await screen.findByRole('heading', { name: 'Cobrança repetida?' }, LOAD)).toBeVisible()
    expect(
      screen.getByText(loose('Netflix de R$ 55,90 apareceu duas vezes na conta Inter')),
    ).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Mercado chegou a 85% do teto' })).toBeVisible()
    expect(screen.getByText('Coruja')).toBeInTheDocument()
    expect(screen.getByText('Jabuti')).toBeInTheDocument()
    expect(screen.getAllByText('Novo')).toHaveLength(2)
    expect(screen.getAllByRole('listitem')).toHaveLength(2)

    // Abrir a caixa marca tudo como lido e o sino zera.
    expect(await screen.findByRole('link', { name: 'Avisos' }, LOAD)).toBeInTheDocument()
    expect(ledger.alerts.every((a) => a.readAt !== null)).toBe(true)
  })

  it('dispensa um aviso e leva ao lançamento citado', async () => {
    const { ledger, second } = withAlerts()
    const { user, router } = renderSignedIn(PATHS.alerts, ledger)

    await user.click(
      await screen.findByRole(
        'button',
        { name: 'Dispensar aviso: Mercado chegou a 85% do teto' },
        LOAD,
      ),
    )
    // A lista antiga fica na tela até a recarga chegar: espera sobrar um.
    await waitFor(() => {
      expect(screen.getAllByRole('listitem')).toHaveLength(1)
    })
    expect(ledger.alerts.some((a) => a.monitorKey === 'budget_threshold')).toBe(false)
    expect(ledger.dismissedAlerts).toHaveLength(1)

    await user.click(screen.getByRole('link', { name: 'Ver lançamento' }))
    await waitFor(() => {
      expect(router.state.location.pathname).toBe(`/lancamentos/${second.id}`)
    })
  })

  it('sem aviso, explica o que vai aparecer', async () => {
    renderSignedIn(PATHS.alerts)
    expect(await screen.findByText('Nenhum aviso por aqui.', {}, LOAD)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Avisos' })).toBeInTheDocument()
  })

  it('nos Ajustes, liga e desliga cada vigia pelo nome do personagem', async () => {
    const ledger = new FakeLedgerGateway()
    const { user } = renderSignedIn(PATHS.settings, ledger)

    const vigias = within(await screen.findByRole('region', { name: 'Vigias' }, LOAD))
    const arara = await vigias.findByRole('checkbox', { name: 'Arara' }, LOAD)
    expect(arara).toBeChecked()
    expect(vigias.getByText(/No dia 16/)).toBeInTheDocument()

    await user.click(arara)
    expect(await vigias.findByRole('checkbox', { name: 'Arara' }, LOAD)).not.toBeChecked()
    expect(ledger.monitors.find((m) => m.monitorKey === 'trends')?.enabled).toBe(false)
    expect(vigias.getByRole('checkbox', { name: 'Coruja' })).toBeChecked()
  })
})
