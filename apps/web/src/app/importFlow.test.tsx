/**
 * Importação, fila de revisão, regras que aprendem, "é o mesmo" e tags, pela
 * interface, com os gateways falsos. O arquivo passa pelo core de verdade
 * (parser, hash e sugestão); só o banco é o falso.
 */
import { CSV_INTER, OFX_CREDIT_CARD } from '@financas/core/import/fixtures'
import { screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { PATHS, transactionPath } from '@financas/app-data/auth/domain/authStep.ts'
import { FakeLedgerGateway } from '@financas/app-data/testing/fakeLedgerGateway.ts'
import { renderSignedIn } from '../test/renderApp.tsx'

async function heading(name: string | RegExp) {
  return screen.findByRole('heading', { level: 1, name })
}

const csvFile = (text: string, name = 'extrato.csv') => new File([text], name, { type: 'text/csv' })

function withAccount() {
  const ledger = new FakeLedgerGateway()
  const account = ledger.addAccount({ name: 'Inter' })
  return { ledger, account }
}

async function importFile(user: ReturnType<typeof renderSignedIn>['user'], file: File) {
  await heading('Importar extrato')
  await user.upload(await screen.findByLabelText('Arquivo (OFX ou CSV)'), file)
  const button = await screen.findByRole('button', { name: /^Importar \d+ lançamentos?$/ })
  await user.click(button)
}

describe('importar extrato', () => {
  it('importa, revisa, aprende a regra e a próxima importação já vem categorizada', async () => {
    const { ledger } = withAccount()
    const { user } = renderSignedIn(PATHS.importStatement, ledger)

    await heading('Importar extrato')
    await user.upload(await screen.findByLabelText('Arquivo (OFX ou CSV)'), csvFile(CSV_INTER))
    expect(
      await screen.findByRole('heading', { name: /CSV do Inter · 04\/11\/2026 a 21\/11\/2026/ }),
    ).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Importar 4 lançamentos' }))
    expect(await screen.findByText('4 novos.')).toBeInTheDocument()
    expect(ledger.transactions.every((t) => t.status === 'pending_review')).toBe(true)

    // Reimportar o mesmo arquivo não duplica nada.
    await user.click(screen.getByRole('button', { name: 'Importar outro arquivo' }))
    await importFile(user, csvFile(CSV_INTER))
    expect(
      await screen.findByText('Nada novo: os 4 lançamentos desse arquivo já estavam no app.'),
    ).toBeInTheDocument()
    expect(ledger.transactions).toHaveLength(4)

    // Revisão: escolhe Mercado para a compra no débito e confirma.
    await user.click(screen.getByRole('button', { name: 'Importar outro arquivo' }))
    await user.click(screen.getByRole('link', { name: 'Lançamentos' }))
    await heading('Lançamentos')
    await user.click(await screen.findByRole('link', { name: 'Início' }))
    await user.click(await screen.findByRole('link', { name: 'Revisar' }))
    await heading('Revisar')
    const item = (await screen.findByText('Compra no debito Mercado Bom Preço')).closest('li')
    if (item === null) throw new Error('item da revisão não encontrado')
    await user.selectOptions(within(item).getByLabelText('Categoria'), 'Mercado')
    await user.click(
      within(item).getByRole('button', { name: 'Confirmar Compra no debito Mercado Bom Preço' }),
    )
    expect(await screen.findByText('Confirmado.')).toBeInTheDocument()
    expect(ledger.rules).toMatchObject([{ pattern: 'mercado bom preco', hits: 1 }])
    await waitFor(() => {
      expect(screen.queryByText('Compra no debito Mercado Bom Preço')).not.toBeInTheDocument()
    })

    // Nova compra no mesmo mercado: já chega com a categoria sugerida.
    await user.click(screen.getByRole('link', { name: 'Lançamentos' }))
    await user.click(await screen.findByRole('link', { name: 'Importar extrato' }))
    await heading('Importar extrato')
    await user.upload(
      await screen.findByLabelText('Arquivo (OFX ou CSV)'),
      csvFile('data;descrição;valor\n25/11/2026;Compra no debito Mercado Bom Preço;-50,00\n'),
    )
    expect(
      await screen.findByText('1 já vem com categoria sugerida pelas suas regras.'),
    ).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Importar 1 lançamento' }))
    await user.click(await screen.findByRole('link', { name: 'Revisar agora' }))
    await heading('Revisar')
    const suggested = (await screen.findByText(/Mercado Bom Preço/)).closest('li')
    if (suggested === null) throw new Error('item sugerido não encontrado')
    expect(within(suggested).getByLabelText('Categoria')).toHaveValue(ledger.category('Mercado').id)
    expect(within(suggested).getByText('Sugerida pelas suas regras.')).toBeInTheDocument()

    // "Confirmar os que já têm categoria" confirma só esse.
    await user.click(screen.getByRole('button', { name: 'Confirmar o que já tem categoria' }))
    expect(await screen.findByText('Confirmado.')).toBeInTheDocument()
    expect(ledger.rules[0]?.hits).toBe(2)
    expect(ledger.transactions.filter((t) => t.status === 'pending_review')).toHaveLength(3)
  })

  it('arquivo que não é extrato: diz o motivo e não mostra prévia', async () => {
    const { ledger } = withAccount()
    const { user } = renderSignedIn(PATHS.importStatement, ledger)
    await heading('Importar extrato')
    await user.upload(
      await screen.findByLabelText('Arquivo (OFX ou CSV)'),
      csvFile('nome;idade\nAna;30\n'),
    )
    expect(await screen.findByRole('alert')).toHaveTextContent('Não reconheci esse arquivo')
    expect(screen.queryByRole('button', { name: /^Importar \d/ })).not.toBeInTheDocument()
  })

  it('fatura em OFX entra no cartão; na conta comum, a prévia pede o cartão', async () => {
    const { ledger } = withAccount()
    const card = ledger.addAccount({ name: 'Nubank', kind: 'credit_card' })
    const { user } = renderSignedIn(PATHS.importStatement, ledger)
    await heading('Importar extrato')
    await user.upload(
      await screen.findByLabelText('Arquivo (OFX ou CSV)'),
      new File([OFX_CREDIT_CARD], 'fatura.ofx', { type: 'application/x-ofx' }),
    )
    expect(await screen.findByText(/Esse arquivo é fatura de cartão/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Importar 1 lançamento' })).toBeDisabled()

    await user.selectOptions(screen.getByLabelText('Conta do extrato'), 'Nubank (cartão)')
    expect(screen.queryByText(/Esse arquivo é fatura de cartão/)).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Importar 1 lançamento' }))
    expect(await screen.findByText('1 novo.')).toBeInTheDocument()
    expect(ledger.transactions).toMatchObject([{ accountId: card.id, amountCents: -1000 }])
  })

  it('fatura do Nubank em CSV: compra entra como gasto no cartão, nunca como receita', async () => {
    const { ledger } = withAccount()
    const card = ledger.addAccount({ name: 'Roxinho', kind: 'credit_card' })
    const { user } = renderSignedIn(PATHS.importStatement, ledger)
    await heading('Importar extrato')
    await user.upload(
      await screen.findByLabelText('Arquivo (OFX ou CSV)'),
      csvFile('date,title,amount\n2026-11-03,Mercado Sol,32.50\n2026-11-04,Padaria,8.90\n'),
    )
    expect(await screen.findByText(/^Esse arquivo é fatura de cartão/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Importar 2 lançamentos' })).toBeDisabled()
    await user.selectOptions(screen.getByLabelText('Conta do extrato'), card.id)
    await user.click(screen.getByRole('button', { name: 'Importar 2 lançamentos' }))
    expect(await screen.findByText('2 novos.')).toBeInTheDocument()
    expect(ledger.transactions.map((t) => [t.accountId, t.amountCents])).toEqual([
      [card.id, -3250],
      [card.id, -890],
    ])
  })

  it('CSV que não diz o que é segue a conta, e avisa quando tudo parece receita', async () => {
    const { ledger } = withAccount()
    const card = ledger.addAccount({ name: 'Roxinho', kind: 'credit_card' })
    const { user } = renderSignedIn(PATHS.importStatement, ledger)
    await heading('Importar extrato')
    await user.upload(
      await screen.findByLabelText('Arquivo (OFX ou CSV)'),
      csvFile('data;descrição;valor\n03/11/2026;A;1,00\n04/11/2026;B;2,00\n05/11/2026;C;3,00\n'),
    )
    expect(await screen.findByText(/vão entrar como dinheiro recebido/)).toBeInTheDocument()
    await user.selectOptions(screen.getByLabelText('Conta do extrato'), card.id)
    await waitFor(() => {
      expect(screen.queryByText(/vão entrar como dinheiro recebido/)).not.toBeInTheDocument()
    })
    await user.click(screen.getByRole('button', { name: 'Importar 3 lançamentos' }))
    expect(await screen.findByText('3 novos.')).toBeInTheDocument()
    expect(ledger.transactions.map((t) => t.amountCents)).toEqual([-100, -200, -300])
  })

  it('extrato de conta no cartão: a prévia pede a conta do banco', async () => {
    const ledger = new FakeLedgerGateway()
    ledger.addAccount({ name: 'Nubank', kind: 'credit_card' })
    const { user } = renderSignedIn(PATHS.importStatement, ledger)
    await heading('Importar extrato')
    expect(await screen.findByText(/use o arquivo da fatura/)).toBeInTheDocument()
    await user.upload(await screen.findByLabelText('Arquivo (OFX ou CSV)'), csvFile(CSV_INTER))
    expect(await screen.findByText(/Esse arquivo é extrato de conta/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Importar 4 lançamentos' })).toBeDisabled()
  })

  it('sem conta ativa, pede para cadastrar uma', async () => {
    const ledger = new FakeLedgerGateway()
    ledger.addAccount({ name: 'Antiga', archived: true })
    renderSignedIn(PATHS.importStatement, ledger)
    expect(await screen.findByRole('link', { name: 'Cadastrar conta' })).toHaveAttribute(
      'href',
      PATHS.accounts,
    )
  })

  it('desfazer a importação apaga os lançamentos dela', async () => {
    const { ledger } = withAccount()
    const { user } = renderSignedIn(PATHS.importStatement, ledger)
    await importFile(user, csvFile(CSV_INTER))
    await screen.findByText('4 novos.')

    const history = (await screen.findByRole('heading', { name: 'Importações recentes' })).closest(
      'section',
    )
    if (history === null) throw new Error('histórico não encontrado')
    await user.click(within(history).getByRole('button', { name: 'Desfazer' }))
    expect(within(history).getByText(/Até 4 lançamentos saem do app/)).toBeInTheDocument()
    await user.click(within(history).getByRole('button', { name: 'Desfazer importação' }))
    await waitFor(() => {
      expect(ledger.transactions).toHaveLength(0)
    })
    await waitFor(() => {
      expect(
        screen.queryByRole('heading', { name: 'Importações recentes' }),
      ).not.toBeInTheDocument()
    })
  })
})

describe('fila de revisão', () => {
  it('o Início mostra quantos esperam revisão e leva até a fila', async () => {
    const { ledger, account } = withAccount()
    for (const description of ['A', 'B']) {
      ledger.addTransaction({
        accountId: account.id,
        amountCents: -100,
        occurredOn: '2026-11-03',
        description,
        source: 'import',
        status: 'pending_review',
      })
    }
    const { user } = renderSignedIn(PATHS.home, ledger)
    expect(await screen.findByRole('heading', { name: 'Para revisar · 2' })).toBeInTheDocument()
    await user.click(screen.getByRole('link', { name: 'Revisar' }))
    await heading('Revisar')
    expect(await screen.findByText('2 lançamentos para revisar.')).toBeInTheDocument()
  })

  it('sem pendentes, o Início não mostra o cartão', async () => {
    const { ledger } = withAccount()
    renderSignedIn(PATHS.home, ledger)
    await screen.findByRole('heading', { name: 'Saldo somado das contas' })
    await screen.findByRole('heading', { name: 'Últimos lançamentos' })
    expect(screen.queryByRole('heading', { name: /Para revisar/ })).not.toBeInTheDocument()
  })

  it('sem pendentes, a fila diz que está tudo revisado e leva a importar', async () => {
    const { ledger } = withAccount()
    renderSignedIn(PATHS.review, ledger)
    expect(await screen.findByText(/Tudo revisado/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Importar extrato' })).toHaveAttribute(
      'href',
      PATHS.importStatement,
    )
  })

  it('linha da fatura do Inter que parece repetida pergunta antes de entrar', async () => {
    const { ledger } = withAccount()
    const card = ledger.addAccount({ name: 'Cartão', kind: 'credit_card' })
    const mine = ledger.addTransaction({
      accountId: card.id,
      amountCents: -8990,
      occurredOn: '2026-12-05',
      description: 'Tênis',
    })
    const base = {
      msg: 'm',
      amountCents: -8990,
      occurredOn: '2026-12-05',
      installment: null,
      reason: 'parece com um que você já lançou',
    }
    ledger.leftovers = {
      lines: [
        { ...base, order: 1, description: 'LOJA DE TENIS', twin: { ...mine } },
        { ...base, order: 2, description: 'ACORDO', reason: 'linha sem data', twin: null },
      ],
      unread: [],
    }
    const { user } = renderSignedIn(PATHS.home, ledger)
    expect(await screen.findByRole('heading', { name: 'Para revisar · 2' })).toBeInTheDocument()
    await user.click(screen.getByRole('link', { name: 'Revisar' }))
    await user.click(await screen.findByRole('button', { name: 'É a mesma: LOJA DE TENIS' }))
    expect(await screen.findByText('Ficou um lançamento só.')).toBeInTheDocument()
    expect(ledger.transactions).toHaveLength(1)
    await user.click(await screen.findByRole('button', { name: 'Lançar: ACORDO' }))
    // Lançada, ela aparece na fila de baixo para a pessoa dar a categoria.
    expect(await screen.findByRole('button', { name: 'Confirmar ACORDO' })).toBeInTheDocument()
  })

  it('"é o mesmo" junta o importado ao lançado à mão, com a categoria dele', async () => {
    const { ledger, account } = withAccount()
    const food = ledger.category('Alimentação')
    ledger.addTransaction({
      accountId: account.id,
      categoryId: food.id,
      amountCents: -3250,
      occurredOn: '2026-11-03',
      description: 'almoço',
    })
    const { user } = renderSignedIn(PATHS.importStatement, ledger)
    await importFile(user, csvFile(CSV_INTER))
    await user.click(await screen.findByRole('link', { name: 'Revisar agora' }))
    await heading('Revisar')

    const warning = await screen.findByText(
      /Parece “almoço” de 03 de nov\., que você já tinha lançado/,
    )
    const item = warning.closest('li')
    if (item === null) throw new Error('item com aviso não encontrado')
    await user.click(within(item).getByRole('button', { name: /^É o mesmo:/ }))
    expect(
      await screen.findByText('Pronto: ficou um lançamento só, com os dados do extrato.'),
    ).toBeInTheDocument()

    const merged = ledger.transactions.find((t) => t.amountCents === -3250)
    expect(ledger.transactions.filter((t) => t.amountCents === -3250)).toHaveLength(1)
    expect(merged).toMatchObject({ source: 'import', status: 'confirmed', categoryId: food.id })
  })

  it('"é o mesmo" sem categoria escolhida junta, mas deixa na fila', async () => {
    const { ledger, account } = withAccount()
    ledger.addTransaction({
      accountId: account.id,
      amountCents: -3250,
      occurredOn: '2026-11-03',
      description: 'almoço',
    })
    const { user } = renderSignedIn(PATHS.importStatement, ledger)
    await importFile(user, csvFile(CSV_INTER))
    await user.click(await screen.findByRole('link', { name: 'Revisar agora' }))
    await heading('Revisar')

    await user.click(await screen.findByRole('button', { name: /^É o mesmo:/ }))
    const notice = await screen.findByText(/Falta escolher a categoria dele/)
    expect(notice).toHaveFocus()
    const merged = ledger.transactions.filter((t) => t.amountCents === -3250)
    expect(merged).toHaveLength(1)
    expect(merged[0]).toMatchObject({ source: 'import', status: 'pending_review' })
    await waitFor(() => {
      expect(screen.queryByText(/Parece “almoço”/)).not.toBeInTheDocument()
    })
    expect(screen.getByText('4 lançamentos para revisar.')).toBeInTheDocument()
  })

  it('"é o mesmo" usa a categoria escolhida na tela', async () => {
    const { ledger, account } = withAccount()
    ledger.addTransaction({
      accountId: account.id,
      categoryId: ledger.category('Alimentação').id,
      amountCents: -3250,
      occurredOn: '2026-11-03',
      description: 'almoço',
    })
    const { user } = renderSignedIn(PATHS.importStatement, ledger)
    await importFile(user, csvFile(CSV_INTER))
    await user.click(await screen.findByRole('link', { name: 'Revisar agora' }))
    await heading('Revisar')

    const item = (await screen.findByText(/Parece “almoço”/)).closest('li')
    if (item === null) throw new Error('item com aviso não encontrado')
    await user.selectOptions(within(item).getByLabelText('Categoria'), 'Mercado')
    await user.click(within(item).getByRole('button', { name: /^É o mesmo:/ }))
    await screen.findByText('Pronto: ficou um lançamento só, com os dados do extrato.')
    expect(ledger.transactions.find((t) => t.amountCents === -3250)).toMatchObject({
      status: 'confirmed',
      categoryId: ledger.category('Mercado').id,
    })
  })

  it('"não é" só esconde o aviso', async () => {
    const { ledger, account } = withAccount()
    ledger.addTransaction({
      accountId: account.id,
      amountCents: -3250,
      occurredOn: '2026-11-04',
      description: 'almoço',
    })
    const { user } = renderSignedIn(PATHS.importStatement, ledger)
    await importFile(user, csvFile(CSV_INTER))
    await user.click(await screen.findByRole('link', { name: 'Revisar agora' }))
    await user.click(await screen.findByRole('button', { name: /^Não é o mesmo:/ }))
    expect(screen.queryByText(/Parece “almoço”/)).not.toBeInTheDocument()
    expect(ledger.transactions.filter((t) => t.amountCents === -3250)).toHaveLength(2)
  })

  it('salvar a edição de um pendente já é revisar, e a regra aprende com a descrição do banco', async () => {
    const { ledger, account } = withAccount()
    const pending = ledger.addTransaction({
      accountId: account.id,
      amountCents: -8990,
      occurredOn: '2026-11-20',
      description: 'Compra no debito - Mercado Bom Preço',
      source: 'import',
      status: 'pending_review',
    })
    const { user } = renderSignedIn(transactionPath(pending.id), ledger)
    await heading('Editar lançamento')
    await user.selectOptions(await screen.findByLabelText('Categoria'), 'Mercado')
    const description = screen.getByLabelText('Descrição')
    await user.clear(description)
    await user.type(description, 'Mercado do mês')
    await user.click(screen.getByRole('button', { name: 'Salvar' }))
    await heading('Lançamentos')

    expect(ledger.transactions[0]).toMatchObject({
      status: 'confirmed',
      description: 'Mercado do mês',
    })
    expect(ledger.rules).toMatchObject([{ pattern: 'mercado bom preco' }])
  })
})

describe('regras', () => {
  it('lista, troca a categoria e apaga', async () => {
    const { ledger } = withAccount()
    ledger.rules.push({
      id: crypto.randomUUID(),
      pattern: 'padaria sol',
      categoryId: ledger.category('Mercado').id,
      hits: 3,
      updatedAt: '2026-11-01T00:00:00Z',
    })
    const { user } = renderSignedIn(PATHS.categories, ledger)
    await heading('Categorias')
    await user.click(screen.getByRole('link', { name: 'Regras de categoria' }))
    await heading('Regras de categoria')

    const select = await screen.findByLabelText(/Quando a descrição tiver “padaria sol”/)
    expect(screen.getByText(/usada 3 vezes/)).toBeInTheDocument()
    await user.selectOptions(select, 'Alimentação')
    expect(await screen.findByText('Regra atualizada.')).toBeInTheDocument()
    expect(ledger.rules[0]?.categoryId).toBe(ledger.category('Alimentação').id)

    await user.click(screen.getByRole('button', { name: 'Excluir a regra “padaria sol”' }))
    expect(await screen.findByText(/Nenhuma regra ainda/)).toBeInTheDocument()
    expect(screen.getByText('Regra excluída.')).toHaveFocus()
    expect(ledger.rules).toHaveLength(0)
  })
})

describe('tags', () => {
  it('cria tag no lançamento, mostra na lista e filtra por ela', async () => {
    const { ledger, account } = withAccount()
    ledger.addTransaction({
      accountId: account.id,
      amountCents: -1000,
      occurredOn: new Date().toISOString().slice(0, 10),
      description: 'Sem tag',
    })
    const { user } = renderSignedIn(PATHS.newTransaction, ledger)
    await heading('Novo lançamento')
    await user.type(screen.getByLabelText('Valor'), '120,00')
    await user.type(screen.getByLabelText('Descrição'), 'Passagem')
    await user.type(screen.getByLabelText('Nova tag'), 'viagem{Enter}')
    expect(await screen.findByRole('button', { name: 'Tirar a tag viagem' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Lançar' }))

    await heading('Lançamentos')
    const tag = ledger.tags[0]
    expect(tag?.name).toBe('viagem')
    expect(ledger.transactions.find((t) => t.description === 'Passagem')?.tagIds).toEqual([tag?.id])

    await user.selectOptions(await screen.findByLabelText('Tag'), 'viagem')
    expect(await screen.findByText('Passagem')).toBeInTheDocument()
    expect(screen.queryByText('Sem tag')).not.toBeInTheDocument()
  })

  it('tag existente é escolhida pelo nome, sem criar outra; o limite é 10', async () => {
    const { ledger } = withAccount()
    for (let i = 1; i <= 10; i += 1) ledger.addTag(`tag ${String(i)}`)
    const { user } = renderSignedIn(PATHS.newTransaction, ledger)
    await heading('Novo lançamento')
    for (let i = 1; i <= 10; i += 1) {
      await user.type(screen.getByLabelText('Nova tag'), `TAG ${String(i)}{Enter}`)
    }
    expect(ledger.tags).toHaveLength(10)
    expect(screen.getAllByRole('button', { name: /^Tirar a tag/ })).toHaveLength(10)
    expect(screen.getByLabelText('Nova tag')).toBeDisabled()
  })

  it('apaga uma tag na tela de tags', async () => {
    const { ledger } = withAccount()
    ledger.addTag('reforma')
    const { user } = renderSignedIn(PATHS.tags, ledger)
    await heading('Tags')
    await user.click(await screen.findByRole('button', { name: 'Excluir a tag “reforma”' }))
    await user.click(screen.getByRole('button', { name: 'Excluir tag' }))
    expect(await screen.findByText('Tag “reforma” excluída.')).toHaveFocus()
    expect(ledger.tags).toHaveLength(0)
  })
})
