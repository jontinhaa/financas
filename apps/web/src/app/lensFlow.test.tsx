/**
 * Lupa (ADR 0037): o resultado local aparece enquanto ele digita; Enter ou
 * "Perguntar à IA" chama a função (aqui, a falsa). A resposta da IA passa pela
 * trava do core, fica guardada por pergunta e nunca traz texto do modelo.
 */
import { screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { PATHS } from '@financas/app-data/auth/domain/authStep.ts'
import { PRIVACY_POLICY_VERSION } from '@financas/app-data/legal/policy.ts'
import { FakeLedgerGateway } from '@financas/app-data/testing/fakeLedgerGateway.ts'
import { renderSignedIn } from '../test/renderApp.tsx'

const LOAD = { timeout: 3000 }

function lensReply(result: Record<string, unknown>) {
  return {
    ok: true as const,
    value: {
      task: 'lens',
      result: {
        match: null,
        coverage: 'none',
        alternatives: [],
        excluded: null,
        period: null,
        ...result,
      },
    },
  }
}

async function openLens(user: ReturnType<typeof renderSignedIn>['user']) {
  await user.click(await screen.findByRole('button', { name: 'Buscar no app' }, LOAD))
  const dialog = await screen.findByRole('dialog', { name: 'Lupa' })
  return within(dialog)
}

describe('Lupa', () => {
  it('abre com o foco no campo, mostra o resultado local sem IA e fecha com Esc', async () => {
    const ledger = new FakeLedgerGateway()
    const { user } = renderSignedIn(PATHS.home, ledger)
    const lens = await openLens(user)
    const input = lens.getByRole('searchbox', { name: 'O que você quer ver?' })
    expect(input).toHaveFocus()

    await user.type(input, 'qual foi meu dia mais gastão?')
    // O exemplo do pedido original: a tela existe e a lupa leva direto para ela.
    expect(lens.getByText('Achei: Calendário de calor.')).toBeInTheDocument()
    const results = lens.getByRole('list', { name: 'Telas' })
    expect(within(results).getByText('Calendário de calor')).toBeInTheDocument()
    expect(within(results).queryByText('em breve')).toBeNull()
    expect(lens.getByRole('link', { name: 'Abrir Calendário de calor' })).toBeInTheDocument()
    expect(ledger.aiCalls).toHaveLength(0)

    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('tela pronta tem "Abrir", navegável pelas setas, e leva direto para ela', async () => {
    const ledger = new FakeLedgerGateway()
    const { user, router } = renderSignedIn(PATHS.home, ledger)
    const lens = await openLens(user)
    await user.type(lens.getByRole('searchbox'), 'ver a fatura do cartão')
    expect(lens.getByText('Achei: Fatura do cartão.')).toBeInTheDocument()

    await user.keyboard('{ArrowDown}')
    const open = lens.getByRole('link', { name: 'Abrir Fatura do cartão' })
    expect(open).toHaveFocus()
    await user.keyboard('{ArrowUp}')
    expect(lens.getByRole('searchbox')).toHaveFocus()

    await user.click(open)
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/contas')
    })
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('Enter pergunta à IA, a trava descarta id inventado e a resposta fica guardada', async () => {
    const ledger = new FakeLedgerGateway()
    ledger.aiConsents.push({ granted: true, policyVersion: PRIVACY_POLICY_VERSION })
    ledger.aiReplies.push(
      lensReply({
        match: 'calendario-de-calor',
        coverage: 'partial',
        alternatives: ['tela-que-nao-existe', 'recordes'],
      }),
    )
    const { user } = renderSignedIn(PATHS.home, ledger)
    const lens = await openLens(user)
    await user.type(lens.getByRole('searchbox'), 'dia q eu mais torrei grana{Enter}')

    expect(
      await lens.findByText(
        'Não tem exatamente isso. A tela mais perto é Calendário de calor.',
        {},
        LOAD,
      ),
    ).toBeInTheDocument()
    expect(ledger.aiCalls).toEqual([{ task: 'lens', text: 'dia q eu mais torrei grana' }])
    const items = within(lens.getByRole('list', { name: 'Telas' })).getAllByRole('listitem')
    expect(items.map((li) => li.querySelector('p')?.firstChild?.textContent)).toEqual([
      'Calendário de calor',
      'Recordes',
    ])
    expect(lens.queryByRole('button', { name: 'Perguntar à IA' })).toBeNull()

    // A mesma pergunta não gasta a cota de novo.
    await user.keyboard('{Enter}')
    expect(ledger.aiCalls).toHaveLength(1)
  })

  it('item excluído mostra o motivo do catálogo', async () => {
    const ledger = new FakeLedgerGateway()
    ledger.aiConsents.push({ granted: true, policyVersion: PRIVACY_POLICY_VERSION })
    ledger.aiReplies.push(
      lensReply({ excluded: 'horario-do-dia', alternatives: ['calendario-de-calor'] }),
    )
    const { user } = renderSignedIn(PATHS.home, ledger)
    const lens = await openLens(user)
    await user.type(lens.getByRole('searchbox'), 'a que horas eu mais gasto?')
    await user.click(lens.getByRole('button', { name: 'Perguntar à IA' }))
    expect(
      await lens.findByText(
        'Isso o Fin4n não mostra, porque a fatura do Inter não traz a hora da compra. Estas são as mais parecidas.',
        {},
        LOAD,
      ),
    ).toBeInTheDocument()
  })

  it('com a IA desligada, fica o resultado local e o caminho para ligar', async () => {
    const ledger = new FakeLedgerGateway()
    const { user } = renderSignedIn(PATHS.home, ledger)
    const lens = await openLens(user)
    await user.type(lens.getByRole('searchbox'), 'quem me deve grana{Enter}')
    expect(await lens.findByText(/A IA está desligada/, {}, LOAD)).toBeInTheDocument()
    expect(lens.getByRole('link', { name: 'Ajustes › IA' })).toHaveAttribute(
      'href',
      '/configuracoes#ia',
    )
    expect(lens.getByRole('link', { name: 'Abrir A receber' })).toBeInTheDocument()
  })

  it('sem cota e com erro, avisa e segue com o resultado local', async () => {
    const ledger = new FakeLedgerGateway()
    ledger.aiConsents.push({ granted: true, policyVersion: PRIVACY_POLICY_VERSION })
    ledger.aiReplies.push({ ok: false, error: 'rate_limited' })
    ledger.aiReplies.push({
      ok: true,
      value: { task: 'lens', result: { texto: 'Seu maior gasto foi R$ 900' } },
    })
    const { user } = renderSignedIn(PATHS.home, ledger)
    const lens = await openLens(user)
    const input = lens.getByRole('searchbox')
    await user.type(input, 'como ta meu orçamento{Enter}')
    expect(await lens.findByText(/amanhã ela volta/, {}, LOAD)).toBeInTheDocument()
    expect(lens.getByRole('link', { name: 'Abrir Orçamento' })).toBeInTheDocument()

    await user.clear(input)
    await user.type(input, 'minhas contas fixas todo mes{Enter}')
    expect(await lens.findByText(/Não consegui falar com a IA agora/, {}, LOAD)).toBeInTheDocument()
    expect(screen.queryByText(/R\$ 900/)).toBeNull()
  })
})
