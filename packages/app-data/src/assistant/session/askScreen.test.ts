import { describe, expect, it } from 'vitest'

import { askScreen } from './askScreen.ts'

const first = (text: string) => {
  const link = askScreen(text)?.links[0]
  return link?.to === 'screen' ? link.id : null
}

describe('askScreen', () => {
  it.each([
    ['abre o orçamento', 'orcamento'],
    ['cadê a retrospectiva?', 'retrospectiva'],
    ['onde vejo quem me deve?', 'a-receber'],
    ['fechar o mês', 'fechamento'],
    ['qual gráfico mostra o dia da semana que eu mais gasto?', 'dia-da-semana'],
  ])('%s', (text, id) => {
    expect(first(text)).toBe(id)
  })

  it.each([
    'quanto gastei com mercado esse mês?',
    'mostra meus gastos com mercado',
    'tacacá 25',
    'quanto ainda posso gastar?',
    'quem tá me devendo?',
  ])('não se mete em %s', (text) => {
    expect(askScreen(text)).toBeNull()
  })
})
