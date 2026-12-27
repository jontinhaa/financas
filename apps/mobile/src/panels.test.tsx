import { act, fireEvent, screen } from '@testing-library/react-native'
import { router } from 'expo-router'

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

const press = async (name: string | RegExp) => {
  await fireEvent.press(await screen.findByRole('button', { name }))
}

async function openPanels() {
  await renderApp()
  await fireEvent.press(await screen.findByText('Ver com dados inventados'))
  await fireEvent.press(await screen.findByRole('tab', { name: 'Painéis' }))
  await screen.findByText('Para onde foi')
}

describe('painéis', () => {
  it('tocar numa categoria mostra a parte dela e leva aos lançamentos', async () => {
    await openPanels()
    await press(/^Mercado, \d+%/)
    expect(await screen.findByText(/% do total$/)).toBeOnTheScreen()
    expect(screen.getByRole('button', { name: /^Mercado, \d+%/, selected: true })).toBeOnTheScreen()
    await fireEvent.press(screen.getByText('Ver os lançamentos de Mercado'))
    expect(await screen.findByText(/^\d+ lançamentos?/)).toBeOnTheScreen()
  })

  it('trocar o período refaz a conta', async () => {
    await openPanels()
    await fireEvent.press(await screen.findByText('Ano'))
    expect(await screen.findByText(/(Sobrou|Faltou) em \d{4}, até agora/)).toBeOnTheScreen()
  })

  it('o dia do calendário abre o valor', async () => {
    await openPanels()
    const [first] = await screen.findAllByRole('button', { name: / de .*: (R|sem gasto)/ })
    if (first === undefined) throw new Error('sem calendário')
    await fireEvent.press(first)
    expect(screen.getAllByRole('button', { selected: true }).length).toBeGreaterThan(0)
  })

  it('cada painel a mais abre com o próprio detalhe', async () => {
    await openPanels()
    await press(/^Como o mês deve fechar/)
    expect(await screen.findByText('Previsão')).toBeOnTheScreen()
  })

  it('o limite do gastinho muda e o painel acompanha', async () => {
    await openPanels()
    await press(/^Ajustar os painéis/)
    await fireEvent.changeText(await screen.findByLabelText('Rendimento por ano, em %'), '900')
    await press('Salvar')
    expect(await screen.findByText('Escreva uma taxa entre 0 e 100.')).toBeOnTheScreen()
  })
})

describe('retrospectiva e semana', () => {
  it('passa as telas, volta e fecha no fim', async () => {
    await openPanels()
    await press(/^Sua retrospectiva/)
    expect(await screen.findByText('No total, você gastou')).toBeOnTheScreen()
    const next = () => screen.getByRole('button', { name: 'Próxima tela' })
    await fireEvent.press(next())
    expect(screen.queryByText('No total, você gastou')).toBeNull()
    await press('Tela anterior')
    // Tocar em cima das letras também passa a tela.
    await fireEvent.press(await screen.findByText('No total, você gastou'), {
      nativeEvent: { pageX: 600 },
    })
    expect(screen.queryByText('No total, você gastou')).toBeNull()
    await press('Tela anterior')
    expect(await screen.findByText('No total, você gastou')).toBeOnTheScreen()
    for (let i = 0; i < 9 && screen.queryByText('Mandar como imagem') === null; i++) {
      await fireEvent.press(next())
    }
    expect(screen.getByText('Mandar como imagem')).toBeOnTheScreen()
  })

  it('tua semana termina no que vem', async () => {
    await openPanels()
    await act(() => {
      router.push('/semana')
    })
    expect(await screen.findByText(/^De .* você gastou$/)).toBeOnTheScreen()
    for (let i = 0; i < 5 && screen.queryByText('Nos próximos 7 dias') === null; i++) {
      await press('Próxima tela')
    }
    expect(screen.getByText('Nos próximos 7 dias')).toBeOnTheScreen()
    await press('Pronto')
    expect(await screen.findByText('Para onde foi')).toBeOnTheScreen()
  })
})
