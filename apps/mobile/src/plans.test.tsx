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

async function openPlans() {
  await renderApp()
  await fireEvent.press(await screen.findByText('Ver com dados inventados'))
  await fireEvent.press(await screen.findByRole('tab', { name: 'Planos' }))
  await screen.findByLabelText(/^Notebook/)
}

const press = async (name: string | RegExp) => {
  await fireEvent.press(await screen.findByRole('button', { name }))
}

describe('planos de compra', () => {
  it('a lista diz de cara quem pode, quem espera e quem não', async () => {
    await openPlans()
    expect(screen.getByLabelText(/^Férias.*Pode comprar/)).toBeOnTheScreen()
    expect(screen.getByLabelText(/^Notebook.*Espere até/)).toBeOnTheScreen()
    expect(screen.getByLabelText(/^Carro usado.*(Por enquanto, não|dá\.)/)).toBeOnTheScreen()
  })

  it('separar dinheiro aparece na hora e dá para desfazer', async () => {
    await openPlans()
    await fireEvent.press(screen.getByLabelText(/^Notebook/))
    await press('Separar')
    for (const key of ['5', '0', '0', '0']) {
      await fireEvent.press(await screen.findByRole('button', { name: key }))
    }
    const buttons = await screen.findAllByRole('button', { name: 'Separar' })
    const last = buttons.at(-1)
    if (last === undefined) throw new Error('sem botão')
    await fireEvent.press(last)
    expect(await screen.findByText('R$ 50,00 separados para Notebook.')).toBeOnTheScreen()
    expect(await screen.findByLabelText(/^Separou R\$ 50,00, hoje/)).toBeOnTheScreen()
    await press('Desfazer')
    await waitFor(() => {
      expect(screen.queryByLabelText(/^Separou R\$ 50,00, hoje/)).toBeNull()
    })
  })

  it('"quero uma moto": pergunta uma coisa por vez, responde e guarda', async () => {
    await openPlans()
    await press(/^Montar outro plano/)
    const field = await screen.findByLabelText('Seu plano')
    await fireEvent.changeText(field, 'quero uma moto')
    await press('Continuar')
    // O preço é obrigatório: sem ele não há resposta nem "não sei".
    const price = await screen.findByLabelText('Sua resposta')
    expect(screen.queryByText('Não sei agora')).toBeNull()
    await fireEvent.changeText(price, 'uns 12 mil')
    await press('Continuar')
    expect(await screen.findByText(/Moto, R\$ 12\.000,00/)).toBeOnTheScreen()
    await press('Não sei agora')
    await press('Guardar nos planos')
    expect(await screen.findByText('Moto entrou nos seus planos.')).toBeOnTheScreen()
    expect(await screen.findByText('Quanto custa de verdade')).toBeOnTheScreen()
  })

  it('"e se eu comprar?" mostra o dia antes e depois, sem gravar', async () => {
    await openPlans()
    await press(/^Vai comprar algo agora/)
    for (const key of ['3', '0', '0', '0', '0']) await press(key)
    await press('Banco Norte, à vista')
    await press('Ver o que muda')
    expect((await screen.findAllByText('Se você comprar')).length).toBeGreaterThan(0)
    expect(screen.getByText('Nos seus planos')).toBeOnTheScreen()
    expect(screen.getByRole('button', { name: 'Comprei, lançar' })).toBeOnTheScreen()
  })

  it('desistir tira da lista e conta o que ficou no bolso', async () => {
    await openPlans()
    await fireEvent.press(screen.getByLabelText(/^Carro usado/))
    await press('Desisti, prefiro guardar')
    expect(await screen.findByText(/que você decidiu não gastar/)).toBeOnTheScreen()
    expect(await screen.findByText('Já decididos')).toBeOnTheScreen()
  })

  it('o Financin entende plano novo e pergunta sobre plano', async () => {
    await renderApp()
    await fireEvent.press(await screen.findByText('Ver com dados inventados'))
    await fireEvent.press(await screen.findByLabelText('Lance ou pergunte ao Financin'))
    const say = async (text: string) => {
      await fireEvent.changeText(await screen.findByLabelText('Mensagem para o Financin'), text)
      await fireEvent.press(screen.getByLabelText('Enviar'))
    }
    await say('quando dá pra comprar o notebook?')
    expect(await screen.findByRole('button', { name: 'Abrir Notebook' })).toBeOnTheScreen()
    await say('quero uma geladeira de 3 mil')
    await press('Montar o plano')
    expect(await screen.findByText(/Geladeira, R\$ 3\.000,00/)).toBeOnTheScreen()
  })
})
