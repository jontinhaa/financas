/**
 * Financin (ADR 0021): o botão flutuante abre o chat, que responde com os
 * dados do app pelo mesmo caminho da caixa "Lance ou pergunte" (core primeiro,
 * IA só se ligada). Continuação e conversa miúda nunca chamam a IA.
 */
import { addDays, toLocalDate } from '@financas/core'
import { screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { PATHS } from '@financas/app-data/auth/domain/authStep.ts'
import { FakeLedgerGateway } from '@financas/app-data/testing/fakeLedgerGateway.ts'
import { renderSignedIn } from '../test/renderApp.tsx'

const LOAD = { timeout: 3000 }

function withData() {
  const ledger = new FakeLedgerGateway()
  const inter = ledger.addAccount({ name: 'Inter', openingBalanceCents: 100000 })
  const category = (name: string) => ledger.categories.find((c) => c.name === name)?.id ?? null
  return { ledger, inter, category }
}

async function openChat(user: ReturnType<typeof renderSignedIn>['user']) {
  await user.click(await screen.findByRole('button', { name: 'Conversar com o Financin' }, LOAD))
  const dialog = await screen.findByRole('dialog', { name: 'Financin' })
  return within(dialog)
}

async function say(
  chat: Awaited<ReturnType<typeof openChat>>,
  user: ReturnType<typeof renderSignedIn>['user'],
  text: string,
) {
  await user.type(chat.getByRole('textbox', { name: 'Mensagem para o Financin' }), text)
  await user.click(chat.getByRole('button', { name: 'Enviar' }))
}

describe('Financin', () => {
  it('abre pelo botão flutuante, se apresenta e fecha com Esc', async () => {
    const { ledger } = withData()
    const { user } = renderSignedIn(PATHS.home, ledger)
    const chat = await openChat(user)
    expect(chat.getByText(/eu sou o Financin/)).toBeInTheDocument()
    expect(chat.getByRole('list', { name: 'Sugestões' })).toBeInTheDocument()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('sugestão responde onde mais gastou, sem IA', async () => {
    const { ledger, inter, category } = withData()
    const today = toLocalDate(new Date())
    ledger.addTransaction({
      accountId: inter.id,
      categoryId: category('Mercado'),
      amountCents: -12050,
      occurredOn: today,
      description: 'Feira',
    })
    const { user } = renderSignedIn(PATHS.home, ledger)
    const chat = await openChat(user)
    await user.click(chat.getByRole('button', { name: 'Onde mais gastei esse mês?' }))
    expect(await chat.findByText(/1\. Mercado: R\$ 120,50 \(100%\)/, {}, LOAD)).toBeInTheDocument()
    expect(chat.queryByRole('list', { name: 'Sugestões' })).toBeNull()
    expect(ledger.aiCalls).toHaveLength(0)
  })

  it('entende a continuação "e no mês passado?" sem mandar a conversa para a IA', async () => {
    const { ledger, inter, category } = withData()
    const today = toLocalDate(new Date())
    const lastMonth = addDays(`${today.slice(0, 8)}01`, -1)
    for (const [amountCents, occurredOn] of [
      [-5000, today],
      [-7000, lastMonth],
    ] as const) {
      ledger.addTransaction({
        accountId: inter.id,
        categoryId: category('Mercado'),
        amountCents,
        occurredOn,
        description: 'Feira',
      })
    }
    const { user } = renderSignedIn(PATHS.home, ledger)
    const chat = await openChat(user)
    await say(chat, user, 'quanto gastei com mercado esse mês?')
    expect(await chat.findByText(/foram R\$ 50,00 com Mercado/, {}, LOAD)).toBeInTheDocument()
    await say(chat, user, 'e no mês passado?')
    expect(await chat.findByText(/foram R\$ 70,00 com Mercado/, {}, LOAD)).toBeInTheDocument()
    expect(ledger.aiCalls).toHaveLength(0)
  })

  it('lançamento pelo chat só grava no toque em Lançar', async () => {
    const { ledger, inter } = withData()
    const { user } = renderSignedIn(PATHS.home, ledger)
    const chat = await openChat(user)
    await say(chat, user, 'almoço 32')
    expect(await chat.findByText('R$ 32,00 · Almoço', {}, LOAD)).toBeInTheDocument()
    expect(ledger.transactions).toHaveLength(0)

    await user.click(chat.getByRole('button', { name: 'Lançar' }))
    expect(await chat.findByText(/Lançado: Almoço/, {}, LOAD)).toBeInTheDocument()
    expect(ledger.transactions).toMatchObject([
      { accountId: inter.id, amountCents: -3200, description: 'Almoço' },
    ])
    expect(ledger.aiCalls).toHaveLength(0)
  })

  it('Descartar não grava nada', async () => {
    const { ledger } = withData()
    const { user } = renderSignedIn(PATHS.home, ledger)
    const chat = await openChat(user)
    await say(chat, user, 'uber 18,50')
    await user.click(await chat.findByRole('button', { name: 'Descartar' }, LOAD))
    expect(await chat.findByText(/Descartado, nada foi gravado/)).toBeInTheDocument()
    expect(ledger.transactions).toHaveLength(0)
  })

  it('oi e ajuda respondem na hora, sem IA', async () => {
    const { ledger } = withData()
    const { user } = renderSignedIn(PATHS.home, ledger)
    const chat = await openChat(user)
    await say(chat, user, 'oi')
    expect(await chat.findByText(/Me pergunte sobre o seu mês/)).toBeInTheDocument()
    await say(chat, user, 'o que você faz?')
    expect(await chat.findByText(/onde mais gastou e quais foram/)).toBeInTheDocument()
    expect(ledger.aiCalls).toHaveLength(0)
  })

  it('a conversa continua ao fechar e abrir de novo', async () => {
    const { ledger } = withData()
    const { user } = renderSignedIn(PATHS.home, ledger)
    let chat = await openChat(user)
    await say(chat, user, 'oi')
    await chat.findByText(/Me pergunte sobre o seu mês/)
    await user.click(chat.getByRole('button', { name: 'Fechar o chat' }))
    chat = await openChat(user)
    expect(chat.getByText(/Me pergunte sobre o seu mês/)).toBeInTheDocument()
  })

  it('some nos formulários, junto com o botão Lançar', async () => {
    const { ledger } = withData()
    renderSignedIn(PATHS.newTransaction, ledger)
    await screen.findByRole('heading', { level: 1 }, LOAD)
    expect(screen.queryByRole('button', { name: 'Conversar com o Financin' })).toBeNull()
  })
})

/**
 * As três perguntas que falharam no teste real (ADR 0023), com nomes
 * inventados: assunto pela descrição, pergunta de volta com botões e
 * resposta curta, e previsão do mês. Tudo no aparelho, sem IA.
 */
/** Os botões da última resposta que tem botões. */
function lastOptions(chat: Awaited<ReturnType<typeof openChat>>) {
  const lists = chat.getAllByRole('list', { name: 'Opções' })
  const last = lists.at(-1)
  if (last === undefined) throw new Error('nenhuma lista de opções')
  return last
}

describe('Financin que conversa (ADR 0023)', () => {
  function withNamorada() {
    const base = withData()
    const lazer = { id: 'lazer', name: 'Lazer', kind: 'expense' as const, parentId: null }
    base.ledger.categories.push(
      { ...lazer, archivedAt: null },
      { id: 'namorada', name: 'Namorada', kind: 'expense', parentId: 'lazer', archivedAt: null },
    )
    base.ledger.addTransaction({
      accountId: base.inter.id,
      categoryId: 'namorada',
      amountCents: -800,
      occurredOn: toLocalDate(new Date()),
      description: 'Pix enviado Bia Souza Lima',
    })
    return base
  }

  it('acha a pessoa pela descrição do Pix e diz onde caiu', async () => {
    const { ledger } = withNamorada()
    const { user } = renderSignedIn(PATHS.home, ledger)
    const chat = await openChat(user)
    await say(chat, user, 'Quanto eu gastei com a bia souza?')
    expect(
      await chat.findByText(
        /foram R\$ 8,00 com bia souza \(1 lançamento\)\. A maior parte em Lazer › Namorada\./,
        {},
        LOAD,
      ),
    ).toBeInTheDocument()
    expect(ledger.aiCalls).toHaveLength(0)
  })

  it('não achou: pergunta de volta, e a resposta curta é entendida', async () => {
    const { ledger } = withNamorada()
    const { user } = renderSignedIn(PATHS.home, ledger)
    const chat = await openChat(user)
    await say(chat, user, 'quanto gastei com academia?')
    expect(await chat.findByText(/Não achei "academia"/, {}, LOAD)).toBeInTheDocument()
    expect(within(lastOptions(chat)).getByRole('button', { name: 'Lazer' })).toBeInTheDocument()

    await say(chat, user, 'A minha namorada')
    expect(
      await chat.findByText(/foram R\$ 8,00 com Lazer › Namorada/, {}, LOAD),
    ).toBeInTheDocument()
    expect(chat.queryByText(/Não achei o valor/)).toBeNull()
    expect(ledger.aiCalls).toHaveLength(0)
  })

  it('o botão da opção responde direto e some depois do toque', async () => {
    const { ledger } = withNamorada()
    const { user } = renderSignedIn(PATHS.home, ledger)
    const chat = await openChat(user)
    await say(chat, user, 'quanto gastei com academia?')
    await chat.findByText(/Não achei "academia"/, {}, LOAD)
    await user.click(within(lastOptions(chat)).getByRole('button', { name: 'Lazer' }))
    expect(await chat.findByText(/foram R\$ 8,00 com Lazer/, {}, LOAD)).toBeInTheDocument()
    expect(chat.queryByRole('button', { name: 'Lazer' })).toBeNull()
    // A resposta já traz as próximas perguntas.
    expect(
      within(lastOptions(chat)).getByRole('button', { name: 'Ver os lançamentos' }),
    ).toBeInTheDocument()
    expect(ledger.aiCalls).toHaveLength(0)
  })

  it('previsão do mês sai do mesmo cálculo do painel', async () => {
    const { ledger } = withNamorada()
    const { user } = renderSignedIn(PATHS.home, ledger)
    const chat = await openChat(user)
    await say(chat, user, 'Qual a previsão de gastos para esse mes?')
    expect(
      await chat.findByText(/Pela previsão, você fecha .* com R\$ .* nas contas/, {}, LOAD),
    ).toBeInTheDocument()
    expect(ledger.aiCalls).toHaveLength(0)
  })
})

describe('Financin puxa assunto (ADR 0023)', () => {
  it('ao abrir, mostra o destaque do mês com botões; sem gasto, só a apresentação', async () => {
    const { ledger, inter, category } = withData()
    ledger.addTransaction({
      accountId: inter.id,
      categoryId: category('Mercado'),
      amountCents: -12050,
      occurredOn: toLocalDate(new Date()),
      description: 'Feira',
    })
    const { user } = renderSignedIn(PATHS.home, ledger)
    const chat = await openChat(user)
    expect(
      await chat.findByText(/A maior parte em Mercado: R\$ 120,50/, {}, LOAD),
    ).toBeInTheDocument()
    await user.click(within(lastOptions(chat)).getByRole('button', { name: 'Ver Mercado' }))
    expect(await chat.findByText(/Feira · R\$ 120,50/, {}, LOAD)).toBeInTheDocument()
    expect(ledger.aiCalls).toHaveLength(0)
  })
})

describe('Financin e a IA (regra 5, ADR 0023)', () => {
  it('pergunta entendida só em parte vai à IA só com a frase, sem nada do banco', async () => {
    const { ledger, inter } = withData()
    ledger.categories.push({
      id: 'namorada',
      name: 'Namorada',
      kind: 'expense',
      parentId: null,
      archivedAt: null,
    })
    ledger.tags.push({ id: 'viagem', name: 'Viagem' })
    ledger.addTransaction({
      accountId: inter.id,
      categoryId: 'namorada',
      amountCents: -800,
      occurredOn: toLocalDate(new Date()),
      description: 'Pix enviado Bia Souza Lima',
    })
    ledger.aiConsents.push({ granted: true, policyVersion: 'teste' })
    ledger.aiReplies.push({
      ok: true,
      value: {
        task: 'question',
        result: {
          intent: 'spent_category',
          period: 'this_month',
          month: null,
          categoryHint: 'bia souza',
        },
      },
    })
    const { user } = renderSignedIn(PATHS.home, ledger)
    const chat = await openChat(user)
    const typed = 'quanto gastei com a bia souza nessa quinzena?'
    await say(chat, user, typed)
    expect(await chat.findByText(/foram R\$ 8,00 com bia souza/, {}, LOAD)).toBeInTheDocument()
    expect(ledger.aiCalls).toEqual([{ task: 'question', text: typed }])
    for (const leak of ['Namorada', 'Viagem', 'Pix enviado', 'Inter', '800', '8,00']) {
      expect(ledger.aiCalls[0]?.text).not.toContain(leak)
    }
  })

  it('"semana passada" o app entende sozinho e não chama a IA (ADR 0045)', async () => {
    const { ledger, inter } = withData()
    ledger.addTransaction({
      accountId: inter.id,
      amountCents: -800,
      // Sete dias atrás cai sempre na semana passada.
      occurredOn: addDays(toLocalDate(new Date()), -7),
      description: 'Pix enviado Bia Souza Lima',
    })
    ledger.aiConsents.push({ granted: true, policyVersion: 'teste' })
    const { user } = renderSignedIn(PATHS.home, ledger)
    const chat = await openChat(user)
    await say(chat, user, 'quanto gastei com a bia souza semana passada?')
    expect(await chat.findByText(/foram R\$ 8,00 com bia souza/, {}, LOAD)).toBeInTheDocument()
    expect(ledger.aiCalls).toEqual([])
  })

  it('frase sem valor que ninguém entende ganha as duas dicas', async () => {
    const { ledger } = withData()
    const { user } = renderSignedIn(PATHS.home, ledger)
    const chat = await openChat(user)
    await say(chat, user, 'almoço inter')
    expect(
      await chat.findByText(/Se for um gasto, falta o valor: almoço 32 inter/, {}, LOAD),
    ).toBeInTheDocument()
  })
})
