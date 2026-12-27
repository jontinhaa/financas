import { act, fireEvent, screen, waitFor } from '@testing-library/react-native'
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

async function openBill(name: string) {
  const [first] = await screen.findAllByText(name)
  if (first === undefined) throw new Error(`sem ${name}`)
  await fireEvent.press(first)
}

async function open(href: Href) {
  await renderApp()
  await fireEvent.press(await screen.findByText('Ver com dados inventados'))
  await act(() => {
    router.push(href)
  })
}

describe('contas a pagar', () => {
  it('mostra o que falta sair, e pular um mês dá para desfazer', async () => {
    await open('/contas-a-pagar')
    expect(await screen.findByText(/^Falta sair em /)).toBeOnTheScreen()
    await openBill('Escola de inglês')
    await press('Neste mês não tem')
    expect(await screen.findByText('Escola de inglês: pulei este vencimento.')).toBeOnTheScreen()
    expect(await screen.findByText('Neste mês não tem')).toBeOnTheScreen()
    await press('Desfazer')
    expect(await screen.findByText(/^Venceu /)).toBeOnTheScreen()
  })

  it('"já está lançado" acha o gasto e marca como paga', async () => {
    await open('/contas-a-pagar')
    await openBill('Escola de inglês')
    await press('Já está lançado')
    await fireEvent.press(await screen.findByText('Nenhum, só marcar como paga'))
    expect(await screen.findByText('Escola de inglês: paga.')).toBeOnTheScreen()
  })

  it('cadastra uma conta nova, cobrando nome e valor', async () => {
    await open('/contas-a-pagar')
    await press('Nova conta')
    await press('Guardar conta')
    expect(await screen.findByText('Dê um nome para a conta.')).toBeOnTheScreen()
    await fireEvent.changeText(screen.getByLabelText('Nome'), 'Condomínio')
    await press('Guardar conta')
    expect(await screen.findByText('Diga quanto costuma ser.')).toBeOnTheScreen()
    await fireEvent.changeText(screen.getByLabelText('Valor'), '32000')
    await press('Guardar conta')
    expect(await screen.findByText('Condomínio entrou nas suas contas.')).toBeOnTheScreen()
    expect((await screen.findAllByText('Condomínio')).length).toBeGreaterThan(0)
  })
})

describe('orçamento e fechamento', () => {
  it('muda o teto de uma categoria e desfaz', async () => {
    await open('/orcamento')
    await press(/^Mercado: .* Mudar o teto$/)
    await press('Tirar o teto')
    expect(await screen.findByText(/^Mercado ficou sem teto a partir de /)).toBeOnTheScreen()
    await press('Desfazer')
    expect(await screen.findByRole('button', { name: /^Mercado: / })).toBeOnTheScreen()
  })

  it('o fechamento mostra o mês e combina um foco', async () => {
    await open('/fechamento')
    expect(await screen.findByText(/^(Sobraram|Faltaram)$/)).toBeOnTheScreen()
    await press('Combinar este foco')
    expect(await screen.findByText(/^Combinado: /)).toBeOnTheScreen()
  })
})

describe('te devem', () => {
  it('um Pix menor que a dívida dá baixa só nessa parte', async () => {
    await open('/te-devem')
    await press('Recebi de Bia')
    // O Pix com o nome dela vem primeiro; nada vem escolhido.
    await fireEvent.press(await screen.findByText('Pix recebido Bia Souza'))
    expect(
      await screen.findByText('Bia pagou R$ 40,00. Faltam R$ 20,00.', { normalizer: plain }),
    ).toBeOnTheScreen()
    await waitFor(() => {
      expect(screen.getAllByText('R$ 20,00', { normalizer: plain }).length).toBeGreaterThan(0)
    })
  })

  it('cobrar pede a chave Pix antes de montar a mensagem', async () => {
    await open('/te-devem')
    await press('Cobrar de Caio')
    await press('Guardar a chave')
    expect(await screen.findByText(/^Essa chave não parece/)).toBeOnTheScreen()
    await press('E-mail')
    await fireEvent.changeText(screen.getByLabelText('Chave'), 'pessoa@exemplo.test')
    await fireEvent.changeText(screen.getByLabelText('Seu nome no Pix'), 'Pessoa Teste')
    await fireEvent.changeText(screen.getByLabelText('Cidade'), 'Belém')
    await press('Guardar a chave')
    expect((await screen.findByLabelText('Mensagem')).props.value).toMatch(/^Oi, Caio!/)
  })
})

/** O real vem com espaço que não quebra. */
function plain(text: string): string {
  return text.replaceAll('\u00a0', ' ')
}
