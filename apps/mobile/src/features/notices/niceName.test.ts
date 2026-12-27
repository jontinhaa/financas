import { niceName, ruleName } from './niceName.ts'

describe('nome que o banco manda em maiúsculas', () => {
  it('fica como a pessoa escreveria', () => {
    expect(niceName('PADARIA DO PORTO')).toBe('Padaria do Porto')
    expect(niceName('AÇAÍ E CIA')).toBe('Açaí e Cia')
  })

  it('nome que já veio escrito direito não muda', () => {
    expect(niceName('iFood')).toBe('iFood')
    expect(niceName('Ana Exemplo')).toBe('Ana Exemplo')
    expect(niceName('')).toBe('')
  })

  it('nome de regra vem em minúsculas do banco', () => {
    expect(ruleName('cine marajo')).toBe('Cine Marajo')
    expect(ruleName('feira do bairro')).toBe('Feira do Bairro')
  })
})
