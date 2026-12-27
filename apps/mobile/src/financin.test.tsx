import { fireEvent, screen, waitFor } from '@testing-library/react-native'

import { renderApp } from './test/renderApp.tsx'

jest.mock('expo-local-authentication', () => ({
  SecurityLevel: { NONE: 0, SECRET: 1, BIOMETRIC_WEAK: 2, BIOMETRIC_STRONG: 3 },
  getEnrolledLevelAsync: () => Promise.resolve(0),
  authenticateAsync: () => Promise.resolve({ success: true }),
}))
jest.mock('./lib/env.ts', () => ({
  env: { supabase: null, webUrl: null, demo: true, version: '0.1.0' },
}))
jest.mock('./lib/deviceStorage.ts')

async function openChat() {
  await renderApp()
  await fireEvent.press(await screen.findByText('Ver com dados inventados'))
  await fireEvent.press(await screen.findByLabelText('Lance ou pergunte ao Financin'))
  await screen.findByLabelText('Mensagem para o Financin')
}

async function say(text: string) {
  await fireEvent.changeText(screen.getByLabelText('Mensagem para o Financin'), text)
  await fireEvent.press(screen.getByLabelText('Enviar'))
}

describe('Financin', () => {
  it('abre com uma saudação só, a dos números do mês', async () => {
    await openChat()
    expect(await screen.findByText(/^Oi! /)).toBeOnTheScreen()
    expect(screen.queryByText(/eu sou o Financin/)).toBeNull()
  })

  it('lança por frase com a conta e a categoria de costume, e desfaz', async () => {
    await openChat()
    await say('tacacá da esquina 25')
    await fireEvent.press(
      await screen.findByRole('button', { name: 'Lançar Tacacá da esquina, R$ 25,00' }),
    )
    expect(await screen.findByText('Lançado')).toBeOnTheScreen()
    await fireEvent.press(screen.getByLabelText('Desfazer o lançamento'))
    expect(await screen.findByText('Descartado. Nada ficou gravado.')).toBeOnTheScreen()
  })

  it('ajusta antes de gravar, na mesma tela de lançar', async () => {
    await openChat()
    await say('tacacá da esquina 25')
    await fireEvent.press(await screen.findByRole('button', { name: 'Ajustar' }))
    expect(await screen.findByLabelText('Valor: R$ 25,00')).toBeOnTheScreen()
    await fireEvent.press(screen.getByRole('button', { name: 'Lançar' }))
    expect(await screen.findByText('Lançado')).toBeOnTheScreen()
    // Gravado uma vez só: o cartão não oferece lançar de novo.
    expect(screen.queryByRole('button', { name: /^Lançar Tacacá/ })).toBeNull()
  })

  it('transferência abre preenchida em vez de virar gasto', async () => {
    await openChat()
    await say('guardei 100 na reserva')
    expect(await screen.findByText(/só muda de conta/)).toBeOnTheScreen()
    await fireEvent.press(screen.getByRole('button', { name: 'Conferir e lançar' }))
    expect(await screen.findByLabelText('Valor: R$ 100,00')).toBeOnTheScreen()
    expect(screen.getByText('Para Reserva')).toBeOnTheScreen()
  })

  it('responde quanto dá por dia e o que vem aí com a mesma conta do Início', async () => {
    await openChat()
    await fireEvent.press(await screen.findByText('Quanto ainda posso gastar?'))
    expect(await screen.findByText(/por dia até|já tem destino|melhor segurar/)).toBeOnTheScreen()
    await waitFor(() => {
      expect(screen.queryByLabelText('Pensando')).toBeNull()
    })
    await fireEvent.press(await screen.findByText('O que vem aí?'))
    expect(await screen.findByText(/^Nos próximos 30 dias/)).toBeOnTheScreen()
  })

  it('"hoje" é só hoje', async () => {
    await openChat()
    await say('quanto gastei hoje?')
    expect(await screen.findByText(/^Hoje, /)).toBeOnTheScreen()
  })
})
