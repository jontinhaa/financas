import { fireEvent, screen } from '@testing-library/react-native'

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

describe('o app de teste', () => {
  it('abre a demonstração e passa pelas abas', async () => {
    await renderApp()
    await fireEvent.press(await screen.findByText('Ver com dados inventados'))
    expect(await screen.findByText(/deve fechar em/)).toBeOnTheScreen()
    expect(await screen.findByText('O que vem aí')).toBeOnTheScreen()
    expect(screen.getByText(/^Livre por dia/)).toBeOnTheScreen()

    await fireEvent.press(screen.getByRole('tab', { name: 'Lançamentos' }))
    expect(await screen.findByLabelText('Mês anterior')).toBeOnTheScreen()

    const [row] = await screen.findAllByLabelText(/, Cartão Norte$/)
    if (row === undefined) throw new Error('sem lançamento')
    await fireEvent.press(row)
    expect(await screen.findByText('Categoria')).toBeOnTheScreen()

    const [close] = screen.getAllByLabelText('Fechar')
    if (close === undefined) throw new Error('folha sem botão de fechar')
    await fireEvent.press(close)
    await fireEvent.press(await screen.findByRole('tab', { name: 'Painéis' }))
    expect(await screen.findByText('Para onde foi')).toBeOnTheScreen()

    await fireEvent.press(screen.getByRole('tab', { name: 'Planos' }))
    expect(await screen.findByText('Carro usado')).toBeOnTheScreen()

    await fireEvent.press(screen.getByLabelText('Ajustes'))
    expect(await screen.findByText('Dados inventados, nada é salvo')).toBeOnTheScreen()
    expect(screen.getByLabelText('Feito por Koraki')).toBeOnTheScreen()
    await fireEvent.press(screen.getByText('Fechar a demonstração'))
    expect(await screen.findByText('Ver com dados inventados')).toBeOnTheScreen()
  })
})
