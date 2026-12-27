/**
 * Contas, categorias e lançamentos pela interface, ponta a ponta, com os
 * gateways falsos (sem rede). Cobrem as telas, o provedor de dados e o guard.
 */
import { currentMonth } from '@financas/core'
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'

import { PATHS, transactionPath } from '@financas/app-data/auth/domain/authStep.ts'
import { formatMonth } from '@financas/app-data/lib/format.ts'
import { FakeLedgerGateway } from '@financas/app-data/testing/fakeLedgerGateway.ts'
import { renderSignedIn } from '../test/renderApp.tsx'

// Intl usa espaço não separável entre "R$" e o número.
const brl = (text: string) =>
  new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '\\s'))

async function heading(name: string | RegExp) {
  return screen.findByRole('heading', { level: 1, name })
}

function withAccount() {
  const ledger = new FakeLedgerGateway()
  const account = ledger.addAccount({ name: 'Inter', openingBalanceCents: 100000 })
  return { ledger, account }
}

describe('primeiros passos', () => {
  it('sem conta, o Início leva a cadastrar uma; o saldo inicial aparece na hora', async () => {
    const { user, ledger } = renderSignedIn(PATHS.home)
    await heading('Início')
    await user.click(await screen.findByRole('link', { name: 'Cadastrar conta' }))

    await heading('Contas')
    await user.click(screen.getByRole('button', { name: 'Nova conta' }))
    await user.type(screen.getByLabelText('Nome'), 'Inter')
    await user.type(screen.getByLabelText('Saldo inicial'), '1.500,00')
    await user.click(screen.getByRole('button', { name: 'Criar conta' }))

    expect(await screen.findByText('Conta “Inter” criada.')).toBeInTheDocument()
    expect(ledger.accounts[0]).toMatchObject({ name: 'Inter', openingBalanceCents: 150000 })
    const list = screen.getByRole('heading', { name: 'Ativas' }).closest('section')
    if (list === null) throw new Error('lista de contas ativas não encontrada')
    expect(await within(list).findAllByText(brl('R$ 1.500,00'))).not.toHaveLength(0)
  })

  it('lançar sem conta pede para cadastrar uma antes', async () => {
    renderSignedIn(PATHS.newTransaction)
    await heading('Novo lançamento')
    expect(screen.getByText(/Antes de lançar, cadastre uma conta/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Cadastrar conta' })).toHaveAttribute(
      'href',
      PATHS.accounts,
    )
  })

  it('falha ao carregar: mostra o erro e deixa tentar de novo', async () => {
    const ledger = new FakeLedgerGateway()
    ledger.failNext = 'network'
    const { user } = renderSignedIn(PATHS.accounts, ledger)
    expect(await screen.findByRole('alert')).toHaveTextContent('Sem conexão com o servidor')
    await user.click(screen.getByRole('button', { name: 'Tentar de novo' }))
    await heading('Contas')
  })
})

describe('contas', () => {
  it('nome repetido é recusado com o motivo', async () => {
    const { ledger } = withAccount()
    const { user } = renderSignedIn(PATHS.accounts, ledger)
    await heading('Contas')
    await user.click(screen.getByRole('button', { name: 'Nova conta' }))
    await user.type(screen.getByLabelText('Nome'), 'inter')
    await user.click(screen.getByRole('button', { name: 'Criar conta' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Já existe uma conta ativa')
  })

  it('saldo inválido: erro no campo, com foco nele', async () => {
    const { user } = renderSignedIn(PATHS.accounts)
    await heading('Contas')
    await user.click(screen.getByRole('button', { name: 'Nova conta' }))
    await user.type(screen.getByLabelText('Nome'), 'Carteira')
    await user.type(screen.getByLabelText('Saldo inicial'), '12,345')
    await user.click(screen.getByRole('button', { name: 'Criar conta' }))
    const field = screen.getByLabelText('Saldo inicial')
    expect(field).toHaveAttribute('aria-invalid', 'true')
    expect(field).toHaveFocus()
  })

  it('conta com lançamentos não é excluída, mas pode ser arquivada e voltar', async () => {
    const { ledger, account } = withAccount()
    ledger.addTransaction({
      accountId: account.id,
      amountCents: -3250,
      occurredOn: '2026-12-05',
      description: 'Almoço',
    })
    const { user } = renderSignedIn(PATHS.accounts, ledger)
    await heading('Contas')

    // Saldo = 1.000,00 de saldo inicial - 32,50.
    expect(await screen.findAllByText(brl('R$ 967,50'))).not.toHaveLength(0)

    await user.click(screen.getByRole('button', { name: 'Editar Inter' }))
    await user.click(screen.getByRole('button', { name: 'Excluir conta' }))
    expect(screen.getByRole('button', { name: 'Excluir de vez' })).toHaveFocus()
    await user.click(screen.getByRole('button', { name: 'Excluir de vez' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Arquive')

    await user.click(screen.getByRole('button', { name: 'Arquivar' }))
    expect(await screen.findByText('“Inter” foi arquivada.')).toBeInTheDocument()
    expect(ledger.accounts[0]?.archivedAt).not.toBeNull()

    await user.click(screen.getByText('Arquivadas (1)'))
    await user.click(screen.getByRole('button', { name: 'Desarquivar' }))
    expect(await screen.findByText('“Inter” voltou.')).toBeInTheDocument()
  })

  it('conta sem lançamentos é excluída', async () => {
    const { ledger } = withAccount()
    const { user } = renderSignedIn(PATHS.accounts, ledger)
    await heading('Contas')
    await user.click(await screen.findByRole('button', { name: 'Editar Inter' }))
    await user.click(screen.getByRole('button', { name: 'Excluir conta' }))
    await user.click(screen.getByRole('button', { name: 'Excluir de vez' }))
    expect(await screen.findByText('Conta “Inter” excluída.')).toBeInTheDocument()
    expect(ledger.accounts).toHaveLength(0)
  })
})

describe('categorias', () => {
  it('cria subcategoria dentro de uma principal do mesmo tipo', async () => {
    const { user, ledger } = renderSignedIn(PATHS.categories)
    await heading('Categorias')
    await user.click(screen.getByRole('button', { name: 'Nova categoria' }))
    await user.type(screen.getByLabelText('Nome'), 'Delivery')
    // Só as principais de gasto aparecem como mãe.
    const parent = screen.getByLabelText('Dentro de')
    expect(within(parent).queryByRole('option', { name: 'Salário' })).toBeNull()
    await user.selectOptions(parent, 'Alimentação')
    await user.click(screen.getByRole('button', { name: 'Criar categoria' }))

    expect(await screen.findByText('Categoria “Delivery” criada.')).toBeInTheDocument()
    const nested = screen.getByRole('list', { name: 'Subcategorias de Alimentação' })
    expect(within(nested).getByText('Delivery')).toBeInTheDocument()
    expect(ledger.category('Delivery').parentId).toBe(ledger.category('Alimentação').id)
  })

  it('principal com subcategorias ativas não é arquivada sem aviso', async () => {
    const ledger = new FakeLedgerGateway()
    const food = ledger.category('Alimentação')
    ledger.categories.push({
      id: crypto.randomUUID(),
      name: 'Delivery',
      kind: 'expense',
      parentId: food.id,
      archivedAt: null,
    })
    const { user } = renderSignedIn(PATHS.categories, ledger)
    await heading('Categorias')
    await user.click(screen.getByRole('button', { name: 'Editar Alimentação' }))
    // Com subcategorias, ela fica como principal.
    expect(screen.getByLabelText('Dentro de')).toBeDisabled()
    await user.click(screen.getByRole('button', { name: 'Arquivar' }))
    expect(await screen.findByText(/tem subcategorias ativas/)).toBeInTheDocument()
    expect(food.archivedAt).toBeNull()
  })

  it('a aba Receitas mostra só as categorias de receita', async () => {
    const { user } = renderSignedIn(PATHS.categories)
    await heading('Categorias')
    await user.click(screen.getByLabelText('Receitas'))
    expect(await screen.findByText('Salário')).toBeInTheDocument()
    expect(screen.queryByText('Mercado')).toBeNull()
  })
})

describe('lançamentos', () => {
  it('lança um gasto e ele aparece no mês certo, com sinal e no resumo', async () => {
    const { ledger, account } = withAccount()
    const { user, router } = renderSignedIn(PATHS.newTransaction, ledger)
    await heading('Novo lançamento')

    await user.type(screen.getByLabelText('Valor'), '32,50')
    await user.type(screen.getByLabelText('Descrição'), 'Almoço')
    fireEvent.change(screen.getByLabelText('Data'), { target: { value: '2026-11-28' } })
    await user.selectOptions(screen.getByLabelText('Categoria'), 'Alimentação')
    await user.click(screen.getByRole('button', { name: 'Lançar' }))

    expect(await screen.findByText('Lançamento salvo.')).toBeInTheDocument()
    expect(router.state.location.pathname).toBe(PATHS.transactions)
    expect(router.state.location.search).toBe('?mes=2026-11')
    expect(screen.getByRole('heading', { name: 'novembro de 2026' })).toBeInTheDocument()
    expect(ledger.transactions[0]).toMatchObject({
      accountId: account.id,
      amountCents: -3250,
      occurredOn: '2026-11-28',
      description: 'Almoço',
      categoryId: ledger.category('Alimentação').id,
    })
    const row = await screen.findByRole('link', { name: /Almoço/ })
    expect(row).toHaveTextContent(brl('−R$ 32,50'))
    expect(row).toHaveTextContent('Alimentação · Inter')
    expect(screen.getByText('Saídas').nextElementSibling).toHaveTextContent(brl('R$ 32,50'))
  })

  it('valor vazio ou com sinal: erro no campo, nada é gravado', async () => {
    const { ledger } = withAccount()
    const { user } = renderSignedIn(PATHS.newTransaction, ledger)
    await heading('Novo lançamento')
    await user.type(screen.getByLabelText('Descrição'), 'Almoço')
    await user.click(screen.getByRole('button', { name: 'Lançar' }))
    expect(screen.getByLabelText('Valor')).toHaveAccessibleDescription('Informe o valor.')
    expect(screen.getByLabelText('Valor')).toHaveFocus()

    await user.type(screen.getByLabelText('Valor'), '-5')
    await user.click(screen.getByRole('button', { name: 'Lançar' }))
    expect(screen.getByLabelText('Valor')).toHaveAccessibleDescription(/sem sinal/)
    expect(ledger.transactions).toHaveLength(0)
  })

  it('receita: a lista de categorias troca e a escolha de gasto é desfeita', async () => {
    const { ledger } = withAccount()
    const { user } = renderSignedIn(PATHS.newTransaction, ledger)
    await heading('Novo lançamento')
    const category = screen.getByLabelText('Categoria')
    await user.selectOptions(category, 'Mercado')

    await user.click(screen.getByLabelText('Receita'))
    expect(category).toHaveValue('')
    expect(within(category).queryByRole('option', { name: 'Mercado' })).toBeNull()

    await user.type(screen.getByLabelText('Valor'), '5.000')
    await user.type(screen.getByLabelText('Descrição'), 'Salário')
    await user.selectOptions(category, 'Salário')
    await user.click(screen.getByRole('button', { name: 'Lançar' }))
    await screen.findByText('Lançamento salvo.')
    expect(ledger.transactions[0]?.amountCents).toBe(500000)
  })

  it('edita e depois exclui um lançamento', async () => {
    const { ledger, account } = withAccount()
    const t = ledger.addTransaction({
      accountId: account.id,
      amountCents: -3250,
      occurredOn: '2026-12-05',
      description: 'Almoço',
    })
    const { user } = renderSignedIn(transactionPath(t.id), ledger)
    await heading('Editar lançamento')
    const amount = await screen.findByLabelText('Valor')
    expect(amount).toHaveValue('32,50')
    expect(screen.getByLabelText('Gasto')).toBeChecked()

    await user.clear(amount)
    await user.type(amount, '40')
    await user.click(screen.getByRole('button', { name: 'Salvar' }))
    expect(await screen.findByText('Alterações salvas.')).toBeInTheDocument()
    expect(ledger.transactions[0]?.amountCents).toBe(-4000)

    await user.click(await screen.findByRole('link', { name: /Almoço/ }))
    await heading('Editar lançamento')
    await user.click(await screen.findByRole('button', { name: 'Excluir lançamento' }))
    await user.click(screen.getByRole('button', { name: 'Excluir de vez' }))
    expect(await screen.findByText('Lançamento excluído.')).toBeInTheDocument()
    expect(ledger.transactions).toHaveLength(0)
  })

  it('lançamento que não existe mais avisa em vez de abrir o formulário', async () => {
    const { ledger } = withAccount()
    renderSignedIn(transactionPath(crypto.randomUUID()), ledger)
    expect(await screen.findByRole('alert')).toHaveTextContent('não existe mais')
    expect(screen.queryByLabelText('Valor')).toBeNull()
  })

  it('anda entre os meses e mostra só os lançamentos de cada um', async () => {
    const { ledger, account } = withAccount()
    ledger.addTransaction({
      accountId: account.id,
      amountCents: -1000,
      occurredOn: '2026-11-30',
      description: 'Padaria',
    })
    ledger.addTransaction({
      accountId: account.id,
      amountCents: 200000,
      occurredOn: '2026-12-01',
      description: 'Salário',
    })
    const { user } = renderSignedIn(`${PATHS.transactions}?mes=2026-11`, ledger)
    await heading('Lançamentos')
    expect(await screen.findByText('Padaria')).toBeInTheDocument()
    expect(screen.queryByText('Salário')).toBeNull()

    await user.click(screen.getByRole('link', { name: 'Próximo mês' }))
    expect(await screen.findByText('Salário')).toBeInTheDocument()
    expect(screen.queryByText('Padaria')).toBeNull()
    expect(screen.getByRole('heading', { name: 'dezembro de 2026' })).toBeInTheDocument()
  })

  it('mês fora da faixa na URL cai no mês corrente em vez de quebrar a tela', async () => {
    const { ledger } = withAccount()
    renderSignedIn(`${PATHS.transactions}?mes=1000-01`, ledger)
    const current = formatMonth(currentMonth(new Date()))
    expect(await screen.findByRole('heading', { level: 2, name: current })).toBeInTheDocument()
  })

  it('no primeiro mês aceito pelo banco não há seta para trás', async () => {
    const { ledger } = withAccount()
    renderSignedIn(`${PATHS.transactions}?mes=2000-01`, ledger)
    expect(await screen.findByRole('link', { name: 'Próximo mês' })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Mês anterior' })).toBeNull()
  })

  it('o Início mostra o saldo somado e os últimos lançamentos', async () => {
    const { ledger, account } = withAccount()
    ledger.addAccount({ name: 'Carteira', kind: 'cash', openingBalanceCents: 5000 })
    ledger.addTransaction({
      accountId: account.id,
      amountCents: -3250,
      occurredOn: '2026-12-05',
      description: 'Almoço',
    })
    renderSignedIn(PATHS.home, ledger)
    await heading('Início')
    // 1.000,00 + 50,00 - 32,50
    const balances = await screen.findByRole('heading', { name: 'Saldo somado das contas' })
    await waitFor(() => {
      expect(balances.closest('section')).toHaveTextContent(brl('R$ 1.017,50'))
    })
    expect(await screen.findByRole('link', { name: /Almoço/ })).toHaveTextContent('05 de dez.')
  })
})

describe('sem internet', () => {
  const original = Object.getOwnPropertyDescriptor(Navigator.prototype, 'onLine')
  afterEach(() => {
    if (original) Object.defineProperty(Navigator.prototype, 'onLine', original)
  })

  it('avisa e trava o botão de gravar até a conexão voltar', async () => {
    const { ledger } = withAccount()
    const { user } = renderSignedIn(PATHS.newTransaction, ledger)
    await heading('Novo lançamento')

    Object.defineProperty(Navigator.prototype, 'onLine', { configurable: true, get: () => false })
    act(() => {
      window.dispatchEvent(new Event('offline'))
    })
    expect(await screen.findByText(/Sem internet/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Lançar' })).toBeDisabled()

    Object.defineProperty(Navigator.prototype, 'onLine', { configurable: true, get: () => true })
    act(() => {
      window.dispatchEvent(new Event('online'))
    })
    await waitFor(() => {
      expect(screen.queryByText(/Sem internet/)).toBeNull()
    })
    await user.type(screen.getByLabelText('Valor'), '1')
    expect(screen.getByRole('button', { name: 'Lançar' })).toBeEnabled()
  })
})
