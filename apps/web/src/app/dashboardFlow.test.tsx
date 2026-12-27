/**
 * Painel do mês pela interface (ADR 0016), com os gateways falsos: resumo,
 * teto do orçamento, "alguém vai te devolver" e a baixa em "Te devem". As
 * datas saem de hoje, para o teste não depender do dia em que roda.
 */
import { currentMonth, shiftMonth, toLocalDate } from '@financas/core'
import { screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { homePath, PATHS, transactionPath } from '@financas/app-data/auth/domain/authStep.ts'
import { FakeLedgerGateway } from '@financas/app-data/testing/fakeLedgerGateway.ts'
import { renderSignedIn } from '../test/renderApp.tsx'

// Intl usa espaço não separável entre "R$" e o número.
const brl = (text: string) =>
  new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '\\s'))

function withMonth() {
  const ledger = new FakeLedgerGateway()
  const bank = ledger.addAccount({ name: 'Inter' })
  const today = toLocalDate(new Date())
  const lunch = ledger.addTransaction({
    accountId: bank.id,
    categoryId: ledger.category('Mercado').id,
    amountCents: -12000,
    occurredOn: today,
    description: 'Almoço',
  })
  ledger.addTransaction({
    accountId: bank.id,
    categoryId: ledger.category('Salário').id,
    amountCents: 500000,
    occurredOn: today,
    description: 'Salário',
  })
  return { ledger, bank, lunch, today }
}

/**
 * O painel lê várias coisas antes de aparecer; com a suíte inteira rodando em
 * paralelo, o 1 s padrão do findBy às vezes não basta.
 */
const LOAD = { timeout: 3000 }

async function region(name: string | RegExp) {
  return within(await screen.findByRole('region', { name }, LOAD))
}

async function panel() {
  return region(/de \d{4}$/)
}

describe('painel do mês', () => {
  it('mostra gasto, receita, previsão e receitas por origem', async () => {
    const { ledger } = withMonth()
    renderSignedIn(PATHS.home, ledger)

    const summary = await panel()
    expect(await summary.findByText(brl('R$ 120,00'))).toBeInTheDocument()
    expect(summary.getByText(brl('R$ 5.000,00'))).toBeInTheDocument()
    expect(summary.getByText('Previsão de saldo no fim do mês')).toBeInTheDocument()
    const income = within(screen.getByRole('region', { name: 'Receitas por origem' }))
    expect(income.getByText('Salário')).toBeInTheDocument()
  })

  it('define um teto e o painel avisa quando passa de 80%', async () => {
    const { ledger } = withMonth()
    const { user } = renderSignedIn(PATHS.home, ledger)

    const budget = await region('Orçamento')
    await user.click(budget.getByRole('link', { name: 'Definir tetos' }))
    await screen.findByRole('heading', { level: 1, name: 'Orçamento' })
    await user.type(await screen.findByLabelText('Mercado'), '140')
    const row = screen.getByLabelText('Mercado').closest('form')
    if (row === null) throw new Error('linha do teto sem formulário')
    await user.click(within(row).getByRole('button', { name: 'Salvar' }))
    expect(await screen.findByText(/Teto de Mercado: R\$\s140,00/)).toBeInTheDocument()
    expect(ledger.budgets).toEqual([
      {
        categoryId: ledger.category('Mercado').id,
        month: currentMonth(new Date()),
        plannedCents: 14000,
      },
    ])

    await user.click(within(screen.getByRole('main')).getByRole('link', { name: 'Início' }))
    const updated = await region('Orçamento')
    expect(await updated.findByText(/86% do teto/)).toBeInTheDocument()
  })

  it('valor de teto inválido não sai da tela', async () => {
    const { ledger } = withMonth()
    const { user } = renderSignedIn(PATHS.budget, ledger)
    await user.type(await screen.findByLabelText('Mercado'), 'abc')
    const row = screen.getByLabelText('Mercado').closest('form')
    if (row === null) throw new Error('linha do teto sem formulário')
    await user.click(within(row).getByRole('button', { name: 'Salvar' }))
    expect(await screen.findByText(/Valor inválido/)).toBeInTheDocument()
    expect(ledger.budgets).toEqual([])
  })

  it('a parte que a Ana vai devolver sai do gasto e a baixa fica em "Te devem"', async () => {
    const { ledger, lunch } = withMonth()
    const { user } = renderSignedIn(transactionPath(lunch.id), ledger)

    const section = await region('Alguém vai te devolver?')
    await user.type(await section.findByLabelText('Quem'), 'Ana')
    await user.type(section.getByLabelText('Quanto'), '200')
    await user.click(section.getByRole('button', { name: 'Adicionar' }))
    expect(await section.findByText(/Passa do que sobra do gasto/)).toBeInTheDocument()

    await user.clear(section.getByLabelText('Quanto'))
    await user.type(section.getByLabelText('Quanto'), '40')
    await user.click(section.getByRole('button', { name: 'Adicionar' }))
    expect(await section.findByText(/Ana te deve R\$\s40,00/)).toBeInTheDocument()
    expect(ledger.reimbursements).toHaveLength(1)

    await user.click(screen.getByRole('link', { name: 'Início' }))
    const summary = await panel()
    expect(await summary.findByText(brl('R$ 80,00'))).toBeInTheDocument()
    const owed = await region(/Te devem/)
    expect(owed.getByText('Ana')).toBeInTheDocument()

    await user.click(owed.getByRole('link', { name: 'Ver e dar baixa' }))
    await screen.findByRole('heading', { level: 1, name: 'Te devem' })
    await user.click(await screen.findByRole('button', { name: /Recebi R\$\s40,00 de Ana/ }))
    await user.click(screen.getByLabelText('Fora do app (dinheiro na mão)'))
    await user.click(screen.getByRole('button', { name: 'Dar baixa' }))
    expect(await screen.findByText(/Baixa feita: Ana te pagou/)).toBeInTheDocument()
    expect(ledger.reimbursements[0]?.settledOn).not.toBeNull()

    await user.click(screen.getByRole('button', { name: /Desfazer a baixa/ }))
    expect(await screen.findByText(/Ana voltou a te dever/)).toBeInTheDocument()
    expect(ledger.reimbursements[0]?.settledOn).toBeNull()
  })

  it('a baixa por uma entrada já lançada liga a entrada ao reembolso', async () => {
    const { ledger, bank, lunch, today } = withMonth()
    ledger.addReimbursement({
      expenseTransactionId: lunch.id,
      debtorName: 'Bruno',
      amountCents: 3000,
    })
    const pix = ledger.addTransaction({
      accountId: bank.id,
      amountCents: 3000,
      occurredOn: today,
      description: 'Pix do Bruno',
    })
    const { user } = renderSignedIn(PATHS.receivables, ledger)

    await user.click(await screen.findByRole('button', { name: /Recebi R\$\s30,00 de Bruno/ }))
    await user.selectOptions(screen.getByLabelText('Entrada'), pix.id)
    await user.click(screen.getByRole('button', { name: 'Dar baixa' }))
    expect(await screen.findByText(/Baixa feita: Bruno te pagou/)).toBeInTheDocument()
    expect(ledger.reimbursements[0]?.settledTransactionId).toBe(pix.id)
  })

  it('mês passado não tem previsão e tem o caminho de volta', async () => {
    const { ledger } = withMonth()
    const { user } = renderSignedIn(homePath(shiftMonth(currentMonth(new Date()), -1)), ledger)

    const summary = await panel()
    expect(await summary.findByText('Gasto')).toBeInTheDocument()
    expect(summary.queryByText('Previsão de saldo no fim do mês')).not.toBeInTheDocument()
    await user.click(summary.getByRole('link', { name: 'Voltar para o mês atual' }))
    expect(await (await panel()).findByText('Previsão de saldo no fim do mês')).toBeInTheDocument()
  })
})
