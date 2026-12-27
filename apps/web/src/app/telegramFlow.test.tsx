/**
 * Vínculo com o Telegram nos Ajustes (ADR 0018): gerar o link de uso único,
 * abrir no Telegram e desvincular com confirmação.
 */
import { BUILTIN_MONITOR_KEYS } from '@financas/core'
import { fireEvent, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { PATHS } from '@financas/app-data/auth/domain/authStep.ts'
import { FakeLedgerGateway } from '@financas/app-data/testing/fakeLedgerGateway.ts'
import { renderSignedIn } from '../test/renderApp.tsx'

const LOAD = { timeout: 3000 }
const LINKED = {
  state: 'linked' as const,
  linkedAt: '2026-12-08T18:00:00Z',
  quietStart: '22:00',
  quietEnd: '07:00',
}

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
    ledger.telegram = LINKED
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
    ledger.telegram = LINKED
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

  it('com o Telegram vinculado, ajusta o horário de silêncio', async () => {
    vi.stubEnv('VITE_TELEGRAM_BOT_USERNAME', 'financas_teste_bot')
    const ledger = new FakeLedgerGateway()
    ledger.telegram = LINKED
    const { user } = renderSignedIn(PATHS.settings, ledger)

    const section = within(await screen.findByRole('region', { name: 'Telegram' }, LOAD))
    const start = await section.findByLabelText('Das', {}, LOAD)
    expect(start).toHaveValue('22:00')
    expect(section.getByLabelText('Até')).toHaveValue('07:00')
    const save = section.getByRole('button', { name: 'Salvar horário' })
    expect(save).toBeDisabled()

    fireEvent.change(start, { target: { value: '23:30' } })
    await user.click(save)
    expect(await section.findByText('Horário salvo.', {}, LOAD)).toBeInTheDocument()
    expect(ledger.telegram).toMatchObject({ quietStart: '23:30', quietEnd: '07:00' })
  })
})

describe('Vigias no Telegram', () => {
  it('sem vínculo, a caixa do Telegram fica desabilitada, com a dica', async () => {
    const ledger = new FakeLedgerGateway()
    renderSignedIn(PATHS.settings, ledger)
    const section = within(await screen.findByRole('region', { name: 'Vigias' }, LOAD))
    const boxes = await section.findAllByRole('checkbox', { name: 'Também no Telegram' }, LOAD)
    expect(boxes).toHaveLength(BUILTIN_MONITOR_KEYS.length)
    for (const box of boxes) expect(box).toBeDisabled()
    expect(section.getByText(/vincule o bot na seção Telegram/)).toBeInTheDocument()
  })

  it('vinculado, cada vigia escolhe se também avisa no Telegram', async () => {
    const ledger = new FakeLedgerGateway()
    ledger.telegram = LINKED
    const { user } = renderSignedIn(PATHS.settings, ledger)
    const section = within(await screen.findByRole('region', { name: 'Vigias' }, LOAD))
    const [coruja] = await section.findAllByRole('checkbox', { name: 'Também no Telegram' }, LOAD)
    if (coruja === undefined) throw new Error('sem a caixa da Coruja')
    expect(coruja).toBeChecked()
    await user.click(coruja)
    await vi.waitFor(() => {
      expect(ledger.monitors.find((m) => m.monitorKey === 'duplicate_charge')?.channel).toBe('app')
    })
    expect(section.queryByText(/vincule o bot na seção Telegram/)).toBeNull()
  })
})
