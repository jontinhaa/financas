/**
 * Compartilhar do Android até a caixa "Lance ou pergunte" (fatia 13b): o
 * texto vira prévia só com o parser local, nunca vai à IA sozinho, e nada é
 * gravado sem o toque em Lançar. Nome, CPF e ID de comprovante não chegam à caixa.
 */
import { act, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'

import { SHARE_TEXTS } from '@financas/app-data/assistant/domain/texts.ts'
import { PATHS } from '@financas/app-data/auth/domain/authStep.ts'
import { SHARE_STORAGE_KEY, SHARE_TTL_MS } from '../features/share/shareInbox.ts'
import { PRIVACY_POLICY_VERSION } from '@financas/app-data/legal/policy.ts'
import { FakeLedgerGateway } from '@financas/app-data/testing/fakeLedgerGateway.ts'
import { FakeAuthGateway } from '@financas/app-data/testing/fakeAuthGateway.ts'
import { renderApp, renderSignedIn } from '../test/renderApp.tsx'

const LOAD = { timeout: 3000 }

const RECEIPT = [
  'Comprovante de Pix',
  'R$ 32,00',
  '12/12/2026 - 14:32:05',
  'Fulana de Tal Exemplo',
  'CPF ***.123.456-**',
  'E12345678202612121432abcdefghij0',
].join('\n')

function share(text: string, at = Date.now()) {
  window.sessionStorage.setItem(SHARE_STORAGE_KEY, JSON.stringify({ text, at }))
}

function withAccount() {
  const ledger = new FakeLedgerGateway()
  const inter = ledger.addAccount({ name: 'Inter', openingBalanceCents: 100000 })
  // IA ligada de propósito: mesmo assim, o compartilhado não vai para ela.
  ledger.aiConsents.push({ granted: true, policyVersion: PRIVACY_POLICY_VERSION })
  return { ledger, inter }
}

async function askBox() {
  return within(await screen.findByRole('region', { name: 'Lance ou pergunte' }, LOAD))
}

afterEach(() => {
  window.sessionStorage.clear()
})

describe('compartilhar do Android', () => {
  it('frase compartilhada abre a prévia, sem IA, e só grava no toque em Lançar', async () => {
    const { ledger, inter } = withAccount()
    share('almoço 32 inter')
    const { user } = renderSignedIn(PATHS.home, ledger)
    const box = await askBox()
    expect(await box.findByText('R$ 32,00 · Almoço', {}, LOAD)).toBeInTheDocument()
    expect(box.getByText(SHARE_TEXTS.badge)).toBeInTheDocument()
    expect(box.getByText(SHARE_TEXTS.previewNote)).toBeInTheDocument()
    expect(ledger.transactions).toHaveLength(0)
    // Lido uma vez: o storage já foi limpo.
    expect(window.sessionStorage.getItem(SHARE_STORAGE_KEY)).toBeNull()

    await user.click(box.getByRole('button', { name: 'Lançar' }))
    expect(await box.findByText(/Lançado: Almoço/, {}, LOAD)).toBeInTheDocument()
    expect(ledger.transactions).toMatchObject([{ accountId: inter.id, amountCents: -3200 }])
    expect(box.queryByText(SHARE_TEXTS.badge)).toBeNull()
    expect(ledger.aiCalls).toHaveLength(0)
  })

  it('comprovante: só o valor vai para a caixa; nome, CPF e ID não; nada vai à IA', async () => {
    const { ledger } = withAccount()
    share(RECEIPT)
    renderSignedIn(PATHS.home, ledger)
    const box = await askBox()
    const input = box.getByRole('textbox', { name: /Frase de lançamento/ })
    expect(await box.findByText(/Faltou dizer o que foi/, {}, LOAD)).toBeInTheDocument()
    expect(input).toHaveValue('32,00')
    expect(box.getByText(new RegExp(SHARE_TEXTS.adjust))).toBeInTheDocument()
    expect(ledger.aiCalls).toHaveLength(0)
    expect(ledger.transactions).toHaveLength(0)
  })

  it('comprovante com dois valores: caixa vazia e aviso', async () => {
    const { ledger } = withAccount()
    share(`${RECEIPT}\nTarifa R$ 1,00`)
    renderSignedIn(PATHS.home, ledger)
    const box = await askBox()
    expect(await box.findByText(SHARE_TEXTS.manyAmounts, {}, LOAD)).toBeInTheDocument()
    expect(box.getByRole('textbox', { name: /Frase de lançamento/ })).toHaveValue('')
    // O foco vai para o aviso, para o leitor de tela ler a falha.
    expect(document.activeElement).toHaveTextContent(SHARE_TEXTS.manyAmounts)
  })

  it('Descartar limpa o texto recebido', async () => {
    const { ledger } = withAccount()
    share('uber 18,50 inter')
    const { user } = renderSignedIn(PATHS.home, ledger)
    const box = await askBox()
    await user.click(await box.findByRole('button', { name: 'Descartar' }, LOAD))
    expect(box.queryByText(SHARE_TEXTS.badge)).toBeNull()
    expect(box.getByRole('textbox', { name: /Frase de lançamento/ })).toHaveValue('')
    expect(ledger.transactions).toHaveLength(0)
  })

  it('Sair apaga o texto compartilhado que ainda esperava', async () => {
    const { ledger } = withAccount()
    const { user } = renderSignedIn(PATHS.settings, ledger)
    share('almoço 32 inter')
    await user.click(await screen.findByRole('button', { name: 'Sair' }, LOAD))
    expect(await screen.findByRole('heading', { name: 'Entrar' }, LOAD)).toBeInTheDocument()
    expect(window.sessionStorage.getItem(SHARE_STORAGE_KEY)).toBeNull()
  })

  it('sessão que cai por fora (outra aba, revogada) também apaga o texto', async () => {
    const { ledger } = withAccount()
    const gateway = new FakeAuthGateway()
    gateway.addUser()
    gateway.current = { email: 'ana@exemplo.test', level: 'aal2' }
    renderApp(PATHS.settings, gateway, ledger)
    await screen.findByRole('button', { name: 'Sair' }, LOAD)
    share('almoço 32 inter')
    await act(() => gateway.signOut())
    expect(await screen.findByRole('heading', { name: 'Entrar' }, LOAD)).toBeInTheDocument()
    expect(window.sessionStorage.getItem(SHARE_STORAGE_KEY)).toBeNull()
  })

  it('quem abre o app deslogado não perde o texto que acabou de compartilhar', async () => {
    share('almoço 32 inter')
    renderApp(PATHS.home, new FakeAuthGateway())
    expect(await screen.findByRole('heading', { name: 'Entrar' }, LOAD)).toBeInTheDocument()
    expect(screen.getByText(SHARE_TEXTS.signInTitle)).toBeInTheDocument()
    expect(window.sessionStorage.getItem(SHARE_STORAGE_KEY)).not.toBeNull()
  })

  it('texto velho (mais de 10 min) não vira prévia', async () => {
    const { ledger } = withAccount()
    share('almoço 32 inter', Date.now() - SHARE_TTL_MS - 1000)
    renderSignedIn(PATHS.home, ledger)
    const box = await askBox()
    expect(await box.findByText(SHARE_TEXTS.expired, {}, LOAD)).toBeInTheDocument()
    expect(box.queryByRole('button', { name: 'Lançar' })).toBeNull()
    expect(document.activeElement).toHaveTextContent(SHARE_TEXTS.expired)
  })
})
