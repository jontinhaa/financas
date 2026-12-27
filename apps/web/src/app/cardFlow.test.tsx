/**
 * Cartão de crédito pela interface (ADR 0015), com os gateways falsos: criar
 * o cartão, comprar parcelado, ver a fatura, pagar como transferência e
 * excluir. As datas saem do core a partir de hoje, para o teste não depender
 * do dia em que roda.
 */
import {
  cardStatements,
  installmentSchedule,
  shiftMonth,
  statementOf,
  statementPeriod,
  toLocalDate,
} from '@financas/core'
import { screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import {
  cardStatementPath,
  PATHS,
  transactionPath,
} from '@financas/app-data/auth/domain/authStep.ts'
import { formatMonth } from '@financas/app-data/lib/format.ts'
import { FakeLedgerGateway } from '@financas/app-data/testing/fakeLedgerGateway.ts'
import { renderSignedIn } from '../test/renderApp.tsx'

// Intl usa espaço não separável entre "R$" e o número.
const brl = (text: string) =>
  new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '\\s'))

const CYCLE = { closingDay: 3, dueDay: 10 }

async function heading(name: string | RegExp) {
  return screen.findByRole('heading', { level: 1, name })
}

function withCard() {
  const ledger = new FakeLedgerGateway()
  const checking = ledger.addAccount({ name: 'Inter' })
  const card = ledger.addAccount({
    name: 'Roxo',
    kind: 'credit_card',
    card: { ...CYCLE, limitCents: 500000 },
  })
  return { ledger, checking, card }
}

/** Uma compra na fatura anterior à aberta hoje: fechada (ou vencida) e sem pagamento. */
function closedStatementPurchase(ledger: FakeLedgerGateway, cardId: string, amountCents: number) {
  const open = statementOf(toLocalDate(new Date()), CYCLE).month
  const previous = statementPeriod(shiftMonth(open, -1), CYCLE)
  ledger.addTransaction({
    accountId: cardId,
    amountCents,
    occurredOn: previous.opensOn,
    description: 'Mercado',
  })
  return previous
}

describe('cartão de crédito', () => {
  it('cadastra o cartão com fechamento, vencimento e limite', async () => {
    const { user, ledger } = renderSignedIn(PATHS.accounts)
    await heading('Contas')
    await user.click(screen.getByRole('button', { name: 'Nova conta' }))
    await user.type(screen.getByLabelText('Nome'), 'Roxo')
    await user.selectOptions(screen.getByLabelText('Tipo'), 'Cartão de crédito')
    expect(screen.getByLabelText('Fatura em aberto antes do app')).toBeInTheDocument()

    // Sem os dias, o formulário pede.
    await user.click(screen.getByRole('button', { name: 'Criar conta' }))
    expect(await screen.findByText('Escolha o dia do fechamento.')).toBeInTheDocument()

    await user.selectOptions(screen.getByLabelText('Dia do fechamento'), 'Dia 3')
    await user.selectOptions(screen.getByLabelText('Dia do vencimento'), 'Dia 10')
    await user.type(screen.getByLabelText('Limite (opcional)'), '5.000,00')
    await user.click(screen.getByRole('button', { name: 'Criar conta' }))

    expect(await screen.findByText('Conta “Roxo” criada.')).toBeInTheDocument()
    expect(ledger.accounts[0]).toMatchObject({
      kind: 'credit_card',
      card: { closingDay: 3, dueDay: 10, limitCents: 500000 },
    })
    expect(screen.getByRole('link', { name: 'Fatura do Roxo' })).toHaveAttribute(
      'href',
      cardStatementPath(ledger.accounts[0]?.id ?? ''),
    )
  })

  it('compra parcelada: prévia, uma parcela por fatura, selo 1/3', async () => {
    const { ledger, card } = withCard()
    const { user } = renderSignedIn(PATHS.newTransaction, ledger)
    await heading('Novo lançamento')

    // À vista na conta comum: o campo nem aparece.
    expect(screen.queryByLabelText('Parcelado em')).not.toBeInTheDocument()
    await user.selectOptions(screen.getByLabelText('Conta'), 'Roxo')
    await user.type(screen.getByLabelText('Valor'), '100,00')
    await user.type(screen.getByLabelText('Descrição'), 'Geladeira')
    await user.selectOptions(screen.getByLabelText('Parcelado em'), '3×')

    const today = toLocalDate(new Date())
    const expected = installmentSchedule({
      purchasedOn: today,
      totalCents: -10000,
      count: 3,
      cycle: CYCLE,
    })
    const firstMonth = formatMonth(expected[0]?.statementMonth ?? '')
    expect(
      screen.getByText(brl(`1ª de R$ 33,34 + 2× de R$ 33,33 · a 1ª na fatura de ${firstMonth}.`)),
    ).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Lançar' }))
    expect(
      await screen.findByText(
        'Compra parcelada salva. Cada parcela aparece no mês dela e na fatura do cartão.',
      ),
    ).toBeInTheDocument()

    const parcels = ledger.transactions.filter((t) => t.accountId === card.id)
    expect(
      parcels.map((t) => [t.installment?.number, t.amountCents, t.occurredOn, t.description]),
    ).toEqual(expected.map((p) => [p.number, p.amountCents, p.occurredOn, 'Geladeira']))
    expect(new Set(parcels.map((t) => t.installment?.groupId)).size).toBe(1)
    expect(await screen.findByText('1/3')).toBeInTheDocument()
  })

  it('fatura fechada: mostra o total, paga como transferência e fica paga', async () => {
    const { ledger, checking, card } = withCard()
    closedStatementPurchase(ledger, card.id, -50000)
    const { user } = renderSignedIn(cardStatementPath(card.id), ledger)
    await heading('Roxo')

    const total = (await screen.findByRole('heading', { name: 'Total da fatura' })).closest(
      'section',
    )
    if (total === null) throw new Error('cartão da fatura não encontrado')
    // Total, "falta pagar" e a frase da situação: nada foi pago ainda.
    expect(within(total).getAllByText(brl('R$ 500,00'))).toHaveLength(3)
    expect(within(total).getByText(/^(Venceu|Fechou)/)).toBeInTheDocument()
    expect(screen.getByText('Limite disponível')).toBeInTheDocument()
    expect(screen.getByText('Mercado')).toBeInTheDocument()

    // Cancelar devolve o foco ao botão que abriu o formulário.
    await user.click(screen.getByRole('button', { name: 'Pagar fatura' }))
    expect(screen.getByRole('heading', { name: 'Pagar fatura' })).toHaveFocus()
    await user.click(screen.getByRole('button', { name: 'Cancelar' }))
    expect(screen.getByRole('button', { name: 'Pagar fatura' })).toHaveFocus()

    await user.click(screen.getByRole('button', { name: 'Pagar fatura' }))
    expect(screen.getByLabelText('Valor')).toHaveValue('500,00')
    await user.click(screen.getByRole('button', { name: 'Registrar pagamento' }))

    const paid = await screen.findByText(brl('Pagamento de R$ 500,00 registrado: saiu de Inter.'))
    expect(paid).toHaveFocus()
    expect(await screen.findByText('Paga')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Pagar fatura' })).not.toBeInTheDocument()

    const legs = ledger.transactions.filter((t) => t.transferId !== null)
    expect(legs.map((t) => [t.accountId, t.amountCents])).toEqual([
      [checking.id, -50000],
      [card.id, 50000],
    ])
    expect(legs.every((t) => t.categoryId === null)).toBe(true)
  })

  it('transferência: não edita, e excluir uma ponta exclui as duas', async () => {
    const { ledger, checking, card } = withCard()
    await ledger.createTransfer({
      fromAccountId: checking.id,
      toAccountId: card.id,
      amountCents: 12000,
      occurredOn: toLocalDate(new Date()),
      description: 'Pagamento da fatura Roxo',
    })
    const leg = ledger.transactions[0]
    if (leg === undefined) throw new Error('transferência não criada')
    const { user } = renderSignedIn(transactionPath(leg.id), ledger)

    await heading('Transferência')
    expect(screen.queryByRole('button', { name: 'Salvar' })).not.toBeInTheDocument()
    expect(screen.getByText('Saiu de')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Excluir transferência' }))
    await user.click(screen.getByRole('button', { name: 'Excluir de vez' }))

    await heading('Lançamentos')
    expect(ledger.transactions).toHaveLength(0)
  })

  it('parcela: avisa qual é e exclui o parcelamento inteiro', async () => {
    const { ledger, card } = withCard()
    await ledger.createInstallmentPurchase({
      accountId: card.id,
      categoryId: null,
      description: 'Sofá',
      parcels: installmentSchedule({
        purchasedOn: toLocalDate(new Date()),
        totalCents: -90000,
        count: 3,
        cycle: CYCLE,
      }),
    })
    const second = ledger.transactions.find((t) => t.installment?.number === 2)
    if (second === undefined) throw new Error('parcela não criada')
    const { user } = renderSignedIn(transactionPath(second.id), ledger)

    await heading('Editar lançamento')
    // O título aparece já no "Carregando…": espera o lançamento chegar.
    expect(await screen.findByText(/Parcela 2 de 3/)).toBeInTheDocument()
    expect(screen.queryByLabelText('Parcelado em')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Excluir as 3 parcelas' }))
    await user.click(screen.getByRole('button', { name: 'Excluir todas' }))

    expect(
      await screen.findByText('Compra parcelada excluída, com todas as parcelas.'),
    ).toBeInTheDocument()
    expect(ledger.transactions).toHaveLength(0)
  })

  it('revisão: entrada importada no cartão vira pagamento da fatura antiga', async () => {
    const { ledger, checking, card } = withCard()
    const previous = closedStatementPurchase(ledger, card.id, -50000)
    ledger.addTransaction({
      accountId: card.id,
      amountCents: 50000,
      occurredOn: toLocalDate(new Date()),
      description: 'PAGAMENTO RECEBIDO',
      source: 'import',
      status: 'pending_review',
    })
    const { user } = renderSignedIn(PATHS.review, ledger)
    await heading('Revisar')

    const item = (await screen.findByText('PAGAMENTO RECEBIDO')).closest('li')
    if (item === null) throw new Error('item da revisão não encontrado')
    expect(within(item).getByLabelText('Saiu de')).toHaveValue(checking.id)
    await user.click(
      within(item).getByRole('button', { name: 'É pagamento da fatura: PAGAMENTO RECEBIDO' }),
    )
    expect(
      await screen.findByText(
        'Pronto: virou pagamento da fatura, saindo de Inter. Ele quita a fatura mais antiga.',
      ),
    ).toBeInTheDocument()

    const legs = ledger.transactions.filter((t) => t.transferId !== null)
    expect(legs.map((t) => [t.accountId, t.amountCents, t.source, t.status])).toEqual([
      [card.id, 50000, 'import', 'confirmed'],
      [checking.id, -50000, 'manual', 'confirmed'],
    ])
    const statements = cardStatements({
      entries: ledger.transactions.filter((t) => t.accountId === card.id),
      cycle: CYCLE,
      openingBalanceCents: 0,
      today: toLocalDate(new Date()),
    })
    expect(statements.find((s) => s.month === previous.month)?.status).toBe('paid')
  })

  it('revisão: entrada em conta comum não oferece pagamento de fatura', async () => {
    const { ledger, checking } = withCard()
    ledger.addTransaction({
      accountId: checking.id,
      amountCents: 50000,
      occurredOn: toLocalDate(new Date()),
      description: 'SALARIO',
      source: 'import',
      status: 'pending_review',
    })
    renderSignedIn(PATHS.review, ledger)
    await screen.findByText('SALARIO')
    expect(screen.queryByRole('button', { name: /^É pagamento da fatura/ })).not.toBeInTheDocument()
  })

  it('o Início lista só até hoje: parcela futura fica no mês dela', async () => {
    const { ledger, card } = withCard()
    await ledger.createInstallmentPurchase({
      accountId: card.id,
      categoryId: null,
      description: 'Sofá',
      parcels: installmentSchedule({
        purchasedOn: toLocalDate(new Date()),
        totalCents: -90000,
        count: 3,
        cycle: CYCLE,
      }),
    })
    renderSignedIn(PATHS.home, ledger)
    await heading('Início')

    const recent = (await screen.findByRole('heading', { name: 'Últimos lançamentos' })).closest(
      'section',
    )
    if (recent === null) throw new Error('cartão dos recentes não encontrado')
    expect(await within(recent).findByText('1/3')).toBeInTheDocument()
    expect(within(recent).queryByText('2/3')).not.toBeInTheDocument()
  })

  it('o Início mostra a fatura que falta pagar e leva até ela', async () => {
    const { ledger, card } = withCard()
    closedStatementPurchase(ledger, card.id, -50000)
    const { user } = renderSignedIn(PATHS.home, ledger)
    await heading('Início')

    const section = (await screen.findByRole('heading', { name: 'Fatura do cartão' })).closest(
      'section',
    )
    if (section === null) throw new Error('cartão das faturas não encontrado')
    expect(await within(section).findByText(/falta pagar/)).toBeInTheDocument()
    expect(within(section).getByText(brl('R$ 500,00'))).toBeInTheDocument()
    await user.click(within(section).getByRole('link', { name: /Roxo/ }))
    await heading('Roxo')
  })
})
