/**
 * Aba Painéis pela interface (ADR 0036), com os gateways falsos: a barra de
 * baixo, o link direto, a troca de período, os ajustes, o vazio e a falha.
 * As datas saem de hoje, para o teste não depender do dia em que roda.
 */
import { toLocalDate } from '@financas/core'
import { screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import { PATHS } from '@financas/app-data/auth/domain/authStep.ts'
import { fail } from '@financas/app-data/ledger/domain/errors.ts'
import { FakeLedgerGateway } from '@financas/app-data/testing/fakeLedgerGateway.ts'
import { renderSignedIn } from '../test/renderApp.tsx'

// Intl usa espaço não separável entre "R$" e o número.
const brl = (text: string) =>
  new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '\\s'))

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
  ledger.addTransaction({
    accountId: bank.id,
    categoryId: ledger.category('Salário').id,
    amountCents: 500000,
    occurredOn: today,
    description: 'Salário',
  })
  return { ledger }
}

async function card(name: string) {
  return within(await screen.findByRole('region', { name }, LOAD))
}

describe('aba Painéis', () => {
  it('fica na barra no lugar de Categorias, e Categorias continua abrindo', async () => {
    const { ledger } = withSpending()
    const { user, router } = renderSignedIn(PATHS.home, ledger)
    const nav = await screen.findByRole('navigation', {}, LOAD)
    expect(within(nav).getByRole('link', { name: 'Painéis' })).toHaveAttribute('href', PATHS.panels)
    expect(within(nav).queryByRole('link', { name: 'Categorias' })).toBeNull()

    await user.click(within(nav).getByRole('link', { name: 'Lançamentos' }))
    await screen.findByRole('heading', { level: 1, name: 'Lançamentos' }, LOAD)
    await user.click(await screen.findByRole('link', { name: 'Categorias' }, LOAD))
    expect(await screen.findByRole('heading', { level: 1, name: 'Categorias' }, LOAD)).toBeVisible()
    expect(router.state.location.pathname).toBe(PATHS.categories)
  })

  it('Ajustes tem o atalho para Categorias', async () => {
    const { user, router } = renderSignedIn(PATHS.settings)
    await user.click(await screen.findByRole('link', { name: 'Abrir categorias' }, LOAD))
    await screen.findByRole('heading', { level: 1, name: 'Categorias' }, LOAD)
    expect(router.state.location.pathname).toBe(PATHS.categories)
  })

  it('mostra os cartões do mês com os números do core', async () => {
    const { ledger } = withSpending()
    renderSignedIn(PATHS.panels, ledger)

    const passed = await card('Gastinhos')
    // Só a padaria passa do limite padrão de R$ 20.
    expect((await passed.findAllByText(brl('R$ 15,00'), {}, LOAD)).length).toBeGreaterThan(0)
    const fees = await card('Juros e tarifas')
    expect(fees.getByText('Nenhum juro nem tarifa no período. Continue assim.')).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 2, name: 'Este mês' })).toBeInTheDocument()
  })

  it('o link direto leva o foco ao título do cartão pedido', async () => {
    const { ledger } = withSpending()
    renderSignedIn(`${PATHS.panels}?g=lugares&periodo=ano`, ledger)

    const title = await screen.findByRole('heading', { level: 3, name: 'Lugares' }, LOAD)
    await vi.waitFor(() => {
      expect(title).toHaveFocus()
    })
    expect(screen.getByRole('radio', { name: 'Ano' })).toBeChecked()
  })

  it('com "reduzir movimento", o link direto pula sem rolagem animada', async () => {
    const { ledger } = withSpending()
    const media = vi.spyOn(window, 'matchMedia').mockImplementation(
      (query: string) =>
        ({
          matches: query.includes('reduce'),
          media: query,
          addEventListener: () => undefined,
          removeEventListener: () => undefined,
        }) as unknown as MediaQueryList,
    )
    const scroll = vi.spyOn(Element.prototype, 'scrollIntoView')
    try {
      renderSignedIn(`${PATHS.panels}?g=gastinhos`, ledger)
      const title = await screen.findByRole('heading', { level: 3, name: 'Gastinhos' }, LOAD)
      await vi.waitFor(() => {
        expect(title).toHaveFocus()
      })
      expect(scroll).toHaveBeenCalledWith({ block: 'start', behavior: 'auto' })
    } finally {
      media.mockRestore()
      scroll.mockRestore()
    }
  })

  it('trocar o período muda a seção e a URL', async () => {
    const { ledger } = withSpending()
    const { user, router } = renderSignedIn(PATHS.panels, ledger)
    await card('Gastinhos')

    await user.click(screen.getByRole('radio', { name: 'Tudo' }))
    expect(screen.getByRole('heading', { level: 2, name: 'Desde o começo' })).toBeInTheDocument()
    expect(router.state.location.search).toBe('?periodo=tudo')

    await user.click(screen.getByRole('radio', { name: 'Intervalo' }))
    const from = screen.getByLabelText('De')
    await user.clear(from)
    await user.type(from, '2999-01-01')
    await user.click(screen.getByRole('button', { name: 'Aplicar' }))
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Escolha a data inicial antes da final, até hoje.',
    )
  })

  it('salva e volta os ajustes ao padrão', async () => {
    const { ledger } = withSpending()
    const { user } = renderSignedIn(PATHS.panels, ledger)
    await card('Gastinhos')

    await user.click(await screen.findByRole('button', { name: 'Ajustes dos painéis' }, LOAD))
    const limit = screen.getByLabelText('Gastinho é até')
    await user.clear(limit)
    await user.type(limit, '200')
    await user.click(screen.getByRole('button', { name: 'Salvar ajustes' }))
    expect(await screen.findByText(/Ajustes salvos\. Gastinho até/)).toBeInTheDocument()
    const small = await card('Gastinhos')
    expect((await small.findAllByText(brl('R$ 135,00'), {}, LOAD)).length).toBeGreaterThan(0)

    await user.click(screen.getByRole('button', { name: 'Voltar ao padrão' }))
    expect(await screen.findByText('Ajustes de volta ao padrão.')).toBeInTheDocument()
    localStorage.clear()
  })

  it('sem lançamento nenhum, cada cartão explica o vazio', async () => {
    renderSignedIn(PATHS.panels)
    const pizza = await card('Pizza das categorias')
    expect(await pizza.findByText('Ainda não tem dado suficiente.', {}, LOAD)).toBeInTheDocument()
  })

  it('se a carga falha, avisa e tenta de novo', async () => {
    const { ledger } = withSpending()
    const original = ledger.listInsightRows
    const spy = vi
      .spyOn(ledger, 'listInsightRows')
      .mockImplementationOnce(() => Promise.resolve(fail('network')))
    const { user } = renderSignedIn(PATHS.panels, ledger)

    expect(
      await screen.findByText(
        'Não deu para carregar os painéis. Confira a internet e tente de novo.',
        {},
        LOAD,
      ),
    ).toBeInTheDocument()
    spy.mockImplementation(original)
    await user.click(screen.getByRole('button', { name: 'Tentar de novo' }))
    expect(await card('Gastinhos')).toBeTruthy()
  })
})
