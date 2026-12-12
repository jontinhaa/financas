/**
 * Financin (ADR 0021): o botão flutuante abre o chat, que responde com os
 * dados do app pelo mesmo caminho da caixa "Lance ou pergunte" (core primeiro,
 * IA só se ligada). Continuação e conversa miúda nunca chamam a IA.
 */
import { addDays, toLocalDate } from '@financas/core'
import { screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { PATHS } from '../features/auth/domain/authStep.ts'
import { FakeLedgerGateway } from '../test/fakeLedgerGateway.ts'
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
    expect(await chat.findByText(/onde mais gastou no mês/)).toBeInTheDocument()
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
