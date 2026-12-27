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

async function openDemo() {
  await renderApp()
  await fireEvent.press(await screen.findByText('Ver com dados inventados'))
  await screen.findByRole('tab', { name: 'Lançamentos' })
}

async function type(...keys: string[]) {
  for (const key of keys) await fireEvent.press(screen.getByRole('button', { name: key }))
}

describe('lançar pelo app', () => {
  it('grava o valor, a descrição e a categoria de costume; o Desfazer tira', async () => {
    await openDemo()
    await fireEvent.press(screen.getByLabelText('Novo lançamento'))
    await type('3', '2', '5', '0')
    expect(screen.getByLabelText('Valor: R$ 32,50')).toBeOnTheScreen()
    await fireEvent.changeText(screen.getByLabelText('Descrição'), 'Tacacá da Esquina')
    // A categoria vem da última vez no mesmo lugar.
    expect(await screen.findByLabelText('Categoria: Comer fora')).toBeOnTheScreen()
    await fireEvent.press(screen.getByRole('button', { name: 'Lançar' }))
    expect(await screen.findByText('Tacacá da Esquina, R$ 32,50. Lançado.')).toBeOnTheScreen()

    await fireEvent.press(await screen.findByRole('tab', { name: 'Lançamentos' }))
    expect(await screen.findAllByLabelText(/^Tacacá da Esquina, −R\$ 32,50/)).not.toHaveLength(0)
    await fireEvent.press(screen.getByText('Desfazer'))
    await waitFor(() => {
      expect(screen.queryAllByLabelText(/^Tacacá da Esquina, −R\$ 32,50/)).toHaveLength(0)
    })
  })

  it('sem valor, diz o que falta e não grava', async () => {
    await openDemo()
    await fireEvent.press(screen.getByLabelText('Novo lançamento'))
    await fireEvent.press(await screen.findByRole('button', { name: 'Lançar' }))
    expect(await screen.findByText('Digite o valor.')).toBeOnTheScreen()
  })

  it('exclui com volta: some na hora, e o Desfazer traz de novo', async () => {
    await openDemo()
    await fireEvent.press(screen.getByRole('tab', { name: 'Lançamentos' }))
    await fireEvent.press(await screen.findByLabelText('Mês anterior'))
    const [rent] = await screen.findAllByLabelText(/^Aluguel, /)
    if (rent === undefined) throw new Error('sem aluguel')
    await fireEvent.press(rent)
    await fireEvent.press(await screen.findByText('Excluir'))
    expect(await screen.findByText('Aluguel excluído.')).toBeOnTheScreen()
    expect(screen.queryAllByLabelText(/^Aluguel, /)).toHaveLength(0)
    await fireEvent.press(screen.getByText('Desfazer'))
    expect(await screen.findAllByLabelText(/^Aluguel, /)).not.toHaveLength(0)
  })

  it('busca no histórico inteiro e soma o que achou', async () => {
    await openDemo()
    await fireEvent.press(screen.getByRole('tab', { name: 'Lançamentos' }))
    await fireEvent.press(await screen.findByLabelText('Buscar em todos os meses'))
    await fireEvent.changeText(
      await screen.findByLabelText('Buscar lançamentos e telas'),
      'aluguel',
    )
    expect(await screen.findByText(/^12 lançamentos, desde /)).toBeOnTheScreen()
    expect(screen.getByText('R$ 10.200,00 em gastos')).toBeOnTheScreen()
  })

  it('mostra a fatura e registra o pagamento como transferência', async () => {
    await openDemo()
    const [accounts] = await screen.findAllByRole('button', { name: 'Contas' })
    if (accounts === undefined) throw new Error('sem atalho')
    await fireEvent.press(accounts)
    await fireEvent.press(await screen.findByLabelText(/^Cartão Norte, R\$/))
    await fireEvent.press(await screen.findByRole('button', { name: 'Registrar pagamento' }))
    const buttons = await screen.findAllByRole('button', { name: 'Registrar pagamento' })
    const last = buttons.at(-1)
    if (last === undefined) throw new Error('sem botão')
    await fireEvent.press(last)
    expect(await screen.findByText(/^Pagamento de R\$ .* registrado\.$/)).toBeOnTheScreen()
    expect(screen.queryByText('Algo deu errado do nosso lado.')).toBeNull()
  })
})
