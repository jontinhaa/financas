import { render, screen } from '@testing-library/react-native'
import { Text } from 'react-native'

import { CompareBar, Row } from './blocks.tsx'

let mockScale = 1
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: () => ({ width: 360, height: 800, scale: 3, fontScale: mockScale }),
}))

const row = (
  <Row title="Fatura Cartão Norte" detail="Valor estimado" trailing={<Text>R$ 10</Text>} />
)

jest.mock('../lib/deviceStorage.ts')

describe('linha de lista', () => {
  it('é uma parada só no leitor de tela, com o valor junto', async () => {
    mockScale = 1
    await render(row)
    expect(screen.getByText('R$ 10').parent?.props.accessible).toBe(true)
    expect(screen.getByText('Fatura Cartão Norte').props.numberOfLines).toBe(1)
  })

  it('com letra grande, o nome ganha linhas e o valor desce', async () => {
    mockScale = 1.5
    await render(row)
    const title = screen.getByText('Fatura Cartão Norte')
    expect(title.props.numberOfLines).toBe(3)
    expect(screen.getByText('R$ 10').parent).toBe(title.parent)
  })

  it('barra lida junto com o rótulo e o valor', async () => {
    await render(<CompareBar label="Usado 47%" value="Livre R$ 5" share={0.47} tint="#fff" track />)
    expect(screen.getByText('Usado 47%').parent?.parent?.props.accessible).toBe(true)
  })
})
