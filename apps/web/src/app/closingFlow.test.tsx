/**
 * Fechamento do mês e cobrar com Pix (ADR 0028) pela interface, com os
 * gateways falsos: as três decisões com o Desfazer, o "Cobrar" com a chave
 * Pix e a baixa sugerida do reembolso. As datas saem de hoje, para o teste
 * não depender do dia em que roda.
 */
import {
  addDays,
  monthName,
  monthOf,
  monthRange,
  readBrCode,
  shiftMonth,
  toLocalDate,
} from '@financas/core'
import { screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'

import { closingPath, PATHS } from '@financas/app-data/auth/domain/authStep.ts'
import { FakeLedgerGateway } from '@financas/app-data/testing/fakeLedgerGateway.ts'
import { renderSignedIn } from '../test/renderApp.tsx'

// Intl usa espaço não separável entre "R$" e o número.
const brl = (text: string) =>
  new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '\\s'))

const LOAD = { timeout: 3000 }

afterEach(() => {
  localStorage.clear()
})

/** Mês passado: salário e seis gastos de R$ 40 em Alimentação, com teto de R$ 150. */
function withLastMonth() {
  const ledger = new FakeLedgerGateway()
  const bank = ledger.addAccount({ name: 'Inter' })
  const today = toLocalDate(new Date())
  const closed = shiftMonth(monthOf(today), -1)
  const target = monthOf(today)
  const first = monthRange(closed).first
  const food = ledger.category('Alimentação')
  ledger.addTransaction({
    accountId: bank.id,
    categoryId: ledger.category('Salário').id,
    amountCents: 500000,
    occurredOn: first,
    description: 'Salário',
  })
  for (let day = 1; day <= 6; day++) {
    ledger.addTransaction({
      accountId: bank.id,
      categoryId: food.id,
      amountCents: -4000,
      occurredOn: addDays(first, day),
      description: 'Delivery',
    })
  }
  ledger.budgets.push({ categoryId: food.id, month: shiftMonth(closed, -3), plannedCents: 15000 })
  // Depois do dia 15, o teto vale para o mês seguinte (ADR 0055).
  const budgetTarget = Number(today.slice(8, 10)) > 15 ? shiftMonth(target, 1) : target
  return { ledger, closed, target, budgetTarget, food }
}

describe('fechamento do mês', () => {
  it('mostra o mês e faz as três decisões, com desfazer', async () => {
    const { ledger, closed, target, budgetTarget, food } = withLastMonth()
    const { user } = renderSignedIn(closingPath(closed), ledger)

    expect(
      await screen.findByRole('heading', { name: `Fechamento de ${monthName(closed)} 🐟` }, LOAD),
    ).toBeInTheDocument()
    const off = await screen.findByRole('heading', { name: 'Fugiu do plano' }, LOAD)
    const offCard = off.closest<HTMLElement>('[aria-labelledby]')
    if (offCard === null) throw new Error('o cartão "Fugiu do plano" sumiu')
    expect(
      within(offCard).getByText(brl('Alimentação: R$ 240,00 de R$ 150,00 (R$ 90,00 acima)')),
    ).toBeInTheDocument()

    // 1 de 3: tetos
    expect(screen.getByText(brl('R$ 150,00 →'), { exact: false })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Ajustar 1 teto' }))
    expect(
      await screen.findByText(`Pronto: 1 teto ajustado para ${monthName(budgetTarget)}.`),
    ).toBeInTheDocument()
    expect(ledger.budgets).toContainEqual({
      categoryId: food.id,
      month: budgetTarget,
      plannedCents: 24000,
    })
    // Outra decisão não tira o Desfazer do cartão dos tetos.
    await user.click(screen.getByRole('button', { name: 'Desfazer os tetos' }))
    expect(await screen.findByText('Desfeito: os tetos voltaram ao que eram.')).toBeInTheDocument()
    expect(ledger.budgets).toContainEqual({
      categoryId: food.id,
      month: budgetTarget,
      plannedCents: 15000,
    })
    await user.click(await screen.findByRole('button', { name: 'Pular os tetos' }))
    expect(await screen.findByText('Pulado: os tetos ficam como estão.')).toBeVisible()

    // 2 de 3: a sobra numa meta nova
    expect(
      await screen.findByRole('heading', {
        name: brl('2 de 3 · Sobraram R$ 4.760,00. Para onde vão?'),
      }),
    ).toBeInTheDocument()
    expect(screen.getByText('O app só anota. A transferência você faz no banco.')).toBeVisible()
    await user.type(screen.getByLabelText('Nome da meta'), 'Reserva')
    await user.click(screen.getByRole('button', { name: 'Anotar na meta' }))
    expect(
      await screen.findByText(brl('R$ 4.760,00 anotados na meta Reserva.'), { selector: 'span' }),
    ).toBeInTheDocument()
    expect(ledger.goalAllocations).toEqual([
      expect.objectContaining({ month: target, amountCents: 476000 }),
    ])

    // 3 de 3: o foco sugerido (6 vezes no mês passado, menos 2)
    expect(screen.getByText('Alimentação no máximo 4 vezes')).toBeInTheDocument()
    expect(screen.getByText(`Em ${monthName(closed)} foram 6 vezes.`)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Uma vez a menos' }))
    await user.click(screen.getByRole('button', { name: 'Valer o foco' }))
    expect(
      await screen.findByText(
        `Foco valendo: Alimentação no máximo 3 vezes em ${monthName(target)}. O Pirarucu avisa quando chegar lá.`,
        { selector: 'span' },
      ),
    ).toBeInTheDocument()
    expect(ledger.focuses).toEqual([
      expect.objectContaining({ month: target, categoryId: food.id, maxCount: 3 }),
    ])
    expect(await screen.findByText(`Fechamento feito. Bom ${monthName(target)}!`)).toBeVisible()
  })

  it('mês sem lançamentos não tem o que fechar', async () => {
    const ledger = new FakeLedgerGateway()
    ledger.addAccount({ name: 'Inter' })
    const closed = shiftMonth(monthOf(toLocalDate(new Date())), -1)
    renderSignedIn(closingPath(closed), ledger)
    expect(
      await screen.findByText(/não tem lançamentos, então não tem o que fechar/, undefined, LOAD),
    ).toBeInTheDocument()
  })
})

/** Um almoço de R$ 120 em que a Bia ficou devendo R$ 40. */
function withDebt() {
  const ledger = new FakeLedgerGateway()
  const bank = ledger.addAccount({ name: 'Inter' })
  const today = toLocalDate(new Date())
  const lunch = ledger.addTransaction({
    accountId: bank.id,
    categoryId: ledger.category('Alimentação').id,
    amountCents: -12000,
    occurredOn: addDays(today, -5),
    description: 'Pizzaria',
  })
  const debt = ledger.addReimbursement({
    expenseTransactionId: lunch.id,
    debtorName: 'Bia',
    amountCents: 4000,
  })
  return { ledger, bank, today, debt }
}

describe('cobrar com Pix', () => {
  it('pede a chave na primeira vez e monta o Pix copia e cola com o valor', async () => {
    const { ledger } = withDebt()
    const { user } = renderSignedIn(PATHS.receivables, ledger)

    await user.click(
      await screen.findByRole('button', { name: brl('Cobrar R$ 40,00 de Bia') }, LOAD),
    )
    expect(await screen.findByText('Falta sua chave Pix')).toBeInTheDocument()
    await user.selectOptions(screen.getByLabelText('Tipo da chave'), 'email')
    await user.type(screen.getByLabelText('Chave Pix'), 'bia@')
    await user.type(screen.getByLabelText('Nome que aparece no Pix'), 'José da Silva')
    await user.type(screen.getByLabelText('Cidade'), 'Belém')
    await user.click(screen.getByRole('button', { name: 'Salvar e cobrar' }))
    expect(await screen.findByText(/Essa chave não parece/)).toBeInTheDocument()
    expect(ledger.pix).toBeNull()

    await user.clear(screen.getByLabelText('Chave Pix'))
    await user.type(screen.getByLabelText('Chave Pix'), 'Jose@Exemplo.com')
    await user.click(screen.getByRole('button', { name: 'Salvar e cobrar' }))
    // Guardada normalizada: minúsculas e sem acento.
    expect(ledger.pix).toEqual({ key: 'jose@exemplo.com', name: 'Jose da Silva', city: 'Belem' })

    const message = await screen.findByLabelText('Mensagem')
    expect((message as HTMLTextAreaElement).value).toMatch(brl('Oi, Bia! Sobre Pizzaria de'))
    const code = screen.getByText(/^000201/).textContent
    const fields = readBrCode(code)
    expect(fields?.get('54')).toBe('40.00')
    expect(fields?.get('59')).toBe('Jose da Silva')
    // Sem o compartilhar (navegador de teste), o botão copia.
    expect(screen.getByRole('button', { name: 'Copiar mensagem' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Copiar código' })).toBeInTheDocument()
  })

  it('a chave fica em Ajustes, onde dá para apagar', async () => {
    const ledger = new FakeLedgerGateway()
    ledger.pix = { key: 'jose@exemplo.com', name: 'Jose', city: 'Belem' }
    const { user } = renderSignedIn(PATHS.settings, ledger)
    expect(await screen.findByText(/E-mail: jose@exemplo\.com/, undefined, LOAD)).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Apagar a chave Pix' }))
    await user.click(await screen.findByRole('button', { name: 'Apagar' }))
    expect(await screen.findByText('Chave Pix apagada.')).toBeInTheDocument()
    expect(ledger.pix).toBeNull()
  })
})

describe('baixa sugerida', () => {
  it('pergunta "É o Pix da Bia?" e dá baixa com um toque', async () => {
    const { ledger, bank, today, debt } = withDebt()
    const pix = ledger.addTransaction({
      accountId: bank.id,
      amountCents: 4000,
      occurredOn: addDays(today, -1),
      description: 'PIX RECEBIDO BIA S',
    })
    const { user } = renderSignedIn(PATHS.receivables, ledger)

    expect(await screen.findByText(/^É o Pix de Bia\?/, undefined, LOAD)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /^Sim, dar baixa/ }))
    expect(await screen.findByText(brl('Baixa feita: Bia te pagou R$ 40,00.'))).toBeInTheDocument()
    expect(ledger.reimbursements.find((r) => r.id === debt.id)?.settledTransactionId).toBe(pix.id)
    expect(screen.queryByText(/^É o Pix de Bia\?/)).not.toBeInTheDocument()
  })

  it('"Não é" fica neste aparelho e a pergunta não volta', async () => {
    const { ledger, bank, today, debt } = withDebt()
    const pix = ledger.addTransaction({
      accountId: bank.id,
      amountCents: 4000,
      occurredOn: addDays(today, -1),
      description: 'PIX RECEBIDO',
    })
    const { user } = renderSignedIn(PATHS.receivables, ledger)

    await user.click(await screen.findByRole('button', { name: /^Não é/ }, LOAD))
    expect(screen.queryByText(/^É o Pix de Bia\?/)).not.toBeInTheDocument()
    expect(localStorage.getItem('financas:baixas-recusadas')).toBe(
      JSON.stringify([`${debt.id}:${pix.id}`]),
    )
    expect(ledger.reimbursements.find((r) => r.id === debt.id)?.settledOn).toBeNull()
  })
})
