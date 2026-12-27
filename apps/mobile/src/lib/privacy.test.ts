import { formatBRL, formatSignedBRL } from '@financas/app-data/lib/format.ts'

import { HIDDEN_MONEY, maskMoney, maskSpoken } from './privacy.ts'

jest.mock('./deviceStorage.ts')

describe('valores escondidos', () => {
  const cases: [string, string][] = [
    [formatBRL(123456), HIDDEN_MONEY],
    [formatBRL(-990), HIDDEN_MONEY],
    [formatSignedBRL(500000), HIDDEN_MONEY],
    [
      `Livre ${formatBRL(132177)} de ${formatBRL(250000)}`,
      `Livre ${HIDDEN_MONEY} de ${HIDDEN_MONEY}`,
    ],
    ['Cabe em R$ 40 mil, em 12×.', `Cabe em ${HIDDEN_MONEY}, em 12×.`],
    ['72% do teto, até o dia 24', '72% do teto, até o dia 24'],
    [`Sobra ${formatBRL(1000)}.`, `Sobra ${HIDDEN_MONEY}.`],
  ]
  it('todo jeito de escrever dinheiro vira pontos; o resto fica', () => {
    for (const [text, expected] of cases) expect(maskMoney(text)).toBe(expected)
  })

  it('o leitor de tela diz que está escondido', () => {
    expect(maskSpoken(`Mercado: ${formatBRL(9900)}`)).toBe('Mercado: valor escondido')
  })
})
