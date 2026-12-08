/**
 * Vínculo com o Telegram nos Ajustes (ADR 0018): gerar o link de uso único,
 * abrir no Telegram e desvincular com confirmação.
 */
import { screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { PATHS } from '../features/auth/domain/authStep.ts'
import { FakeLedgerGateway } from '../test/fakeLedgerGateway.ts'
import { renderSignedIn } from '../test/renderApp.tsx'

const LOAD = { timeout: 3000 }

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('Telegram nos Ajustes', () => {
  it('gera o link de uso único e abre o bot numa aba nova', async () => {
    vi.stubEnv('VITE_TELEGRAM_BOT_USERNAME', 'financas_teste_bot')
    const ledger = new FakeLedgerGateway()
    const { user } = renderSignedIn(PATHS.settings, ledger)

    const section = within(await screen.findByRole('region', { name: 'Telegram' }, LOAD))
    await user.click(await section.findByRole('button', { name: 'Vincular o Telegram' }, LOAD))

    const open = await section.findByRole('link', { name: 'Abrir no Telegram' }, LOAD)
    expect(open).toHaveAttribute(
      'href',
      'https://t.me/financas_teste_bot?start=token00000000000000001',
    )
    expect(open).toHaveAttribute('target', '_blank')
    expect(open).toHaveAttribute('rel', expect.stringContaining('noopener'))
    expect(section.getByText(/vale por 10 minutos e funciona uma vez/)).toBeInTheDocument()
    expect(section.getByRole('button', { name: 'Copiar link' })).toBeInTheDocument()

    // O link venceu: gera outro no lugar.
    await user.click(section.getByRole('button', { name: 'Gerar outro link' }))
    await vi.waitFor(() => {
      expect(section.getByRole('link', { name: 'Abrir no Telegram' })).toHaveAttribute(
        'href',
        'https://t.me/financas_teste_bot?start=token00000000000000002',
      )
    })

    // A pessoa vinculou no Telegram e volta para a tela.
    ledger.telegram = { state: 'linked', linkedAt: '2026-12-08T18:00:00Z' }
    await user.click(section.getByRole('button', { name: 'Já vinculei' }))
    expect(await section.findByText(/Vinculado desde/, {}, LOAD)).toBeInTheDocument()

    // Desvinculou: o link já usado não volta para a tela.
    await user.click(section.getByRole('button', { name: 'Desvincular o Telegram' }))
    await user.click(section.getByRole('button', { name: 'Desvincular' }))
    expect(
      await section.findByRole('button', { name: 'Vincular o Telegram' }, LOAD),
    ).toBeInTheDocument()
    expect(section.queryByRole('link', { name: 'Abrir no Telegram' })).toBeNull()
  })

  it('desvincula só depois de confirmar', async () => {
    vi.stubEnv('VITE_TELEGRAM_BOT_USERNAME', 'financas_teste_bot')
    const ledger = new FakeLedgerGateway()
    ledger.telegram = { state: 'linked', linkedAt: '2026-12-08T18:00:00Z' }
    const { user } = renderSignedIn(PATHS.settings, ledger)

    const section = within(await screen.findByRole('region', { name: 'Telegram' }, LOAD))
    await user.click(await section.findByRole('button', { name: 'Desvincular o Telegram' }, LOAD))
    await user.click(section.getByRole('button', { name: 'Cancelar' }))
    expect(ledger.telegram.state).toBe('linked')

    await user.click(section.getByRole('button', { name: 'Desvincular o Telegram' }))
    await user.click(section.getByRole('button', { name: 'Desvincular' }))
    expect(
      await section.findByRole('button', { name: 'Vincular o Telegram' }, LOAD),
    ).toBeInTheDocument()
    expect(ledger.telegram.state).toBe('unlinked')
  })

  it('muitas tentativas viram aviso, sem link na tela', async () => {
    vi.stubEnv('VITE_TELEGRAM_BOT_USERNAME', 'financas_teste_bot')
    const ledger = new FakeLedgerGateway()
    const { user } = renderSignedIn(PATHS.settings, ledger)

    const section = within(await screen.findByRole('region', { name: 'Telegram' }, LOAD))
    const button = await section.findByRole('button', { name: 'Vincular o Telegram' }, LOAD)
    ledger.failNext = 'rate_limited'
    await user.click(button)
    expect(await section.findByRole('alert', {}, LOAD)).toHaveTextContent(/Muitas tentativas/)
    expect(section.queryByRole('link', { name: 'Abrir no Telegram' })).toBeNull()
  })

  it('sem o nome do bot configurado, explica em vez de gerar link', async () => {
    vi.stubEnv('VITE_TELEGRAM_BOT_USERNAME', '')
    renderSignedIn(PATHS.settings)
    const section = within(await screen.findByRole('region', { name: 'Telegram' }, LOAD))
    expect(
      await section.findByText('O bot do Telegram não está configurado nesta instância.', {}, LOAD),
    ).toBeInTheDocument()
    expect(section.queryByRole('button', { name: 'Vincular o Telegram' })).toBeNull()
  })
})
