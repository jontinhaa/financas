/**
 * Retrospectiva pela interface (ADR 0036): escolher o período, passar as
 * telas por toque e teclado, revelar o lugar, fechar com Esc e a tela de
 * recorde que aparece uma vez só. Os gastos são de hoje, então caem no ano
 * corrente e o dia de hoje vira recorde recente.
 */
import { toLocalDate } from '@financas/core'
import { screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'

import { PATHS } from '@financas/app-data/auth/domain/authStep.ts'
import { FakeLedgerGateway } from '@financas/app-data/testing/fakeLedgerGateway.ts'
import { renderSignedIn } from '../test/renderApp.tsx'

const LOAD = { timeout: 3000 }

function withSpending() {
  const ledger = new FakeLedgerGateway()
  const bank = ledger.addAccount({ name: 'Inter' })
  const today = toLocalDate(new Date())
  ledger.addTransaction({
    accountId: bank.id,
    categoryId: ledger.category('Mercado').id,
    amountCents: -12000,
    occurredOn: today,
    description: 'Supermercado Bom Preço',
  })
  ledger.addTransaction({
    accountId: bank.id,
    categoryId: ledger.category('Alimentação').id,
    amountCents: -1500,
    occurredOn: today,
    description: 'Padaria',
  })
  return { ledger, today }
}

async function stories() {
  return within(await screen.findByRole('dialog', {}, LOAD))
}

afterEach(() => {
  localStorage.clear()
})

describe('retrospectiva', () => {
  it('começa no ano corrente e passa as telas por toque e teclado', async () => {
    const { ledger, today } = withSpending()
    const { user } = renderSignedIn(PATHS.wrapped, ledger)

    const year = today.slice(0, 4)
    expect(
      await screen.findByRole('heading', { level: 2, name: `Retrospectiva ${year}` }, LOAD),
    ).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: 'Ano' })).toBeChecked()
    expect(screen.queryByRole('radio', { name: 'Semana' })).toBeNull()

    await user.click(await screen.findByRole('button', { name: 'Começar' }, LOAD))
    const dialog = await stories()
    expect(dialog.getByText('No total, você gastou')).toBeInTheDocument()
    expect(dialog.getByText(/^Tela 1 de \d+\.$/)).toBeInTheDocument()
    expect(dialog.getByRole('button', { name: 'Tela anterior' })).toHaveAttribute(
      'aria-disabled',
      'true',
    )

    await user.click(dialog.getByRole('button', { name: 'Próxima tela' }))
    expect(dialog.getByText(/^Tela 2 de \d+\.$/)).toBeInTheDocument()
    await user.keyboard('{ArrowLeft}')
    expect(dialog.getByText(/^Tela 1 de \d+\.$/)).toBeInTheDocument()
    await user.keyboard('{ArrowRight}')
    expect(dialog.getByText(/^Tela 2 de \d+\.$/)).toBeInTheDocument()

    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.getByRole('button', { name: 'Começar' })).toBeInTheDocument()
  })

  it('o link direto abre na tela pedida, e o lugar só aparece ao revelar', async () => {
    const { ledger } = withSpending()
    const { user } = renderSignedIn(`${PATHS.wrapped}?tela=retro-lugar`, ledger)

    const dialog = await stories()
    expect(
      dialog.getByText('Fora as contas fixas, o lugar onde você mais gastou foi'),
    ).toBeInTheDocument()
    expect(dialog.queryByText('Supermercado Bom Preço')).toBeNull()
    await user.click(dialog.getByRole('button', { name: 'Revelar' }))
    expect(dialog.getByText('Supermercado Bom Preço')).toBeInTheDocument()

    await user.click(dialog.getByRole('button', { name: 'Fechar a retrospectiva' }))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('a tela de recorde aparece uma vez e some depois de fechada', async () => {
    const { ledger } = withSpending()
    const { user } = renderSignedIn(`${PATHS.wrapped}?tela=retro-recorde`, ledger)

    const dialog = await stories()
    expect(dialog.getByText(/^Recorde novo:/)).toBeInTheDocument()
    await user.click(dialog.getByRole('button', { name: 'Fechar' }))
    expect(dialog.queryByText(/^Recorde novo:/)).toBeNull()

    // Andando até o fim, ela não volta.
    for (let i = 0; i < 10; i++) await user.keyboard('{ArrowRight}')
    expect(dialog.queryByText(/^Recorde novo:/)).toBeNull()
    expect(dialog.getByRole('button', { name: 'Salvar imagem' })).toBeInTheDocument()
  })

  it('o resumo avisa quando não consegue gerar a imagem', async () => {
    const { ledger } = withSpending()
    const { user } = renderSignedIn(`${PATHS.wrapped}?tela=retro-resumo`, ledger)

    const dialog = await stories()
    // O jsdom não desenha em canvas: cai no aviso, sem quebrar a tela.
    await user.click(dialog.getByRole('button', { name: 'Salvar imagem' }))
    expect(
      await dialog.findByText('Não deu para gerar a imagem. Tente de novo.'),
    ).toBeInTheDocument()
  })

  it('sem gasto no período, explica e não abre as telas', async () => {
    renderSignedIn(PATHS.wrapped)
    expect(await screen.findByText(/Nenhum gasto neste período/, {}, LOAD)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Começar' })).toBeNull()
  })
})
