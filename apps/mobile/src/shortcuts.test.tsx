import { fireEvent, screen, within } from '@testing-library/react-native'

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

async function openHome() {
  await renderApp()
  await fireEvent.press(await screen.findByText('Ver com dados inventados'))
  await screen.findByText('O que vem aí')
}

describe('achar as coisas a partir do Início', () => {
  it('cada atalho leva à sua tela', async () => {
    await openHome()
    for (const [name, inside] of [
      ['A pagar', /^Falta sair em /],
      ['Orçamento', /^Com teto$/],
      ['Te devem', /^Para receber$/],
      ['Fechamento', /^(Sobraram|Faltaram)$/],
    ] as const) {
      await fireEvent.press(screen.getByRole('button', { name }))
      expect(await screen.findByText(inside)).toBeOnTheScreen()
      const back = screen.getAllByLabelText('Voltar').at(-1)
      if (back === undefined) throw new Error('sem voltar')
      await fireEvent.press(back)
    }
  })

  it('A pagar, Orçamento e Te devem vêm primeiro no Início e não se repetem nos Painéis', async () => {
    await openHome()
    const names = ['A pagar', 'Orçamento', 'Te devem', 'Contas', 'Sua semana', 'Fechamento']
    const chips = screen
      .getAllByRole('button')
      .map((chip) => names.find((name) => within(chip).queryByText(name) !== null))
      .filter((name) => name !== undefined)
    expect(chips.slice(0, 3)).toEqual(['A pagar', 'Orçamento', 'Te devem'])

    await fireEvent.press(screen.getByRole('tab', { name: 'Painéis' }))
    expect(await screen.findByText('Rever o mês')).toBeOnTheScreen()
    for (const kept of ['Sua semana', 'Fechamento', 'Sair das dívidas']) {
      expect(screen.getByText(kept)).toBeOnTheScreen()
    }
    for (const moved of ['Contas a pagar', 'A pagar', 'Orçamento', 'Te devem']) {
      expect(screen.queryByText(moved)).toBeNull()
    }
  })

  it('a conta do cartão de cima não se repete na lista do que vem aí', async () => {
    await openHome()
    expect(
      await screen.findByText(
        /^Escola de inglês venceu há \d+ dias$|^Escola de inglês venceu ontem$/,
      ),
    ).toBeOnTheScreen()
    expect(screen.queryByText('Escola de inglês')).toBeNull()
    expect(screen.getByText(/^Ver os \d+ dos próximos 30 dias$/)).toBeOnTheScreen()
  })
})
