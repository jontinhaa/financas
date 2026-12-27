import { act, fireEvent, screen } from '@testing-library/react-native'
import { router, type Href } from 'expo-router'

import { valuesHidden, setValuesHidden } from './lib/privacy.ts'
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

interface Node {
  props?: Record<string, unknown>
  children?: (Node | string)[] | null
}

/** Todo texto, rótulo, dica e valor de leitor de tela que está na tela. */
function words(node: Node | string | (Node | string)[] | null): string[] {
  if (node === null) return []
  if (typeof node === 'string') return [node]
  if (Array.isArray(node)) return node.flatMap(words)
  const { accessibilityLabel, accessibilityHint, accessibilityValue } = node.props ?? {}
  return [
    ...[accessibilityLabel, accessibilityHint].filter((v) => typeof v === 'string'),
    ...(accessibilityValue === undefined ? [] : [JSON.stringify(accessibilityValue)]),
    // Texto partido em pedaços ("R$ " e "10,00") conta inteiro.
    (node.children ?? []).filter((c) => typeof c === 'string').join(''),
    ...words(node.children ?? null),
  ]
}

const money = () =>
  words(screen.toJSON() as Node | Node[] | null).filter((w) => /\d,\d{2}|R\$\s?\d/.test(w))

describe('valores escondidos', () => {
  afterEach(async () => {
    await act(() => {
      setValuesHidden(false)
    })
  })

  it('o olho do topo esconde e mostra, e a escolha fica no aparelho', async () => {
    await renderApp()
    await fireEvent.press(await screen.findByText('Ver com dados inventados'))
    await screen.findByText(/^Livre por dia|^Sem folga/)
    expect(money().length).toBeGreaterThan(5)
    await fireEvent.press(await screen.findByRole('button', { name: 'Esconder valores' }))
    expect(valuesHidden()).toBe(true)
    expect(money()).toEqual([])
    await fireEvent.press(await screen.findByRole('button', { name: 'Mostrar valores' }))
    expect(money().length).toBeGreaterThan(5)
  })

  const screens: [Href, RegExp][] = [
    ['/lancamentos', /^Mercado/],
    ['/planos', /^Separado para o que você quer$/],
    ['/paineis', /^Para onde foi/],
    ['/contas', /^O cartão fica fora/],
    ['/contas-a-pagar', /^Falta sair em /],
    ['/orcamento', /^Com teto$/],
    ['/te-devem', /^Para receber$/],
    ['/fechamento', /^(Sobraram|Faltaram)$/],
    ['/semana', /./],
    ['/retrospectiva', /./],
  ]
  for (const [href, ready] of screens) {
    it(`${typeof href === 'string' ? href : ''} não deixa um valor passar`, async () => {
      setValuesHidden(true)
      await renderApp()
      await fireEvent.press(await screen.findByText('Ver com dados inventados'))
      await screen.findByText(/^Livre por dia|^Sem folga/)
      await act(() => {
        router.push(href)
      })
      await screen.findAllByText(ready)
      expect(money()).toEqual([])
    })
  }
})
