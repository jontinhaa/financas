/** Lupa dentro da busca e plano para sair das dívidas, na demonstração. */
import { act, fireEvent, screen } from '@testing-library/react-native'
import { router, type Href } from 'expo-router'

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
async function open(href: Href) {
  await renderApp()
  await fireEvent.press(await screen.findByText('Ver com dados inventados'))
  await act(() => {
    router.push(href)
  })
}
const ask = async (text: string) => {
  await fireEvent.changeText(await screen.findByLabelText('Buscar lançamentos e telas'), text)
}

describe('lupa', () => {
  it('a pergunta acha a tela, e o toque leva até ela', async () => {
    await open('/busca')
    await ask('qual foi meu dia mais gastão')
    expect(await screen.findByText('A tela que responde')).toBeOnTheScreen()
    await press(/^Calendário de calor/)
    expect(await screen.findByText(/, dia a dia$/)).toBeOnTheScreen()
  })

  it('pedir o mesmo painel duas vezes abre as duas', async () => {
    await open('/busca')
    for (const go of [1, 2]) {
      if (go === 2) {
        await act(() => {
          router.push('/busca')
        })
      }
      await ask('juros')
      const [row] = (await screen.findAllByRole('button', { name: /^Juros e tarifas/ })).slice(-1)
      if (row === undefined) throw new Error('sem a tela')
      await fireEvent.press(row)
      await fireEvent.press(await screen.findByLabelText('Fechar'))
    }
  })

  it('nome de loja acha os lançamentos; a IA só entra no toque', async () => {
    await open('/busca')
    await ask('posto rio capim')
    expect((await screen.findAllByText('Posto Rio Capim')).length).toBeGreaterThan(0)
    expect(screen.queryByText('A tela que responde')).toBeNull()
    await press('Achar a tela com a IA')
    expect(await screen.findByText(/^A ajuda da IA está desligada/)).toBeOnTheScreen()
  })
})

describe('sair das dívidas', () => {
  it('cobra os números, monta o plano e joga fora ao mexer', async () => {
    await open('/dividas')
    await press('Calcular')
    expect(screen.queryByText('O plano')).toBeNull()
    await fireEvent.changeText(screen.getByLabelText('Quanto você deve'), '100000')
    await fireEvent.changeText(screen.getByLabelText('Juros ao mês, em %'), '10')
    await fireEvent.changeText(screen.getByLabelText('Quanto dá para pagar, no total'), '5000')
    await press('Calcular')
    expect(await screen.findByText('Assim a dívida não acaba')).toBeOnTheScreen()
    await fireEvent.changeText(screen.getByLabelText('Quanto dá para pagar, no total'), '60000')
    expect(screen.queryByText('Assim a dívida não acaba')).toBeNull()
    await press('Calcular')
    expect(await screen.findByText(/^Acaba em cerca de 2 meses e custa R\$/)).toBeOnTheScreen()
  })

  it('os painéis levam até ela', async () => {
    await open('/paineis')
    await press(/^Sair das dívidas/)
    expect(await screen.findByLabelText('Juros ao mês, em %')).toBeOnTheScreen()
  })
})
