import { describe, expect, it } from 'vitest'

import { isStopword, lensStem, lensStems, lensWords, normalizeLensText } from './normalize.ts'

describe('normalizeLensText', () => {
  it('tira acento, pontuação e maiúsculas', () => {
    expect(normalizeLensText('  Qual o MEU dia mais gastão?! ')).toBe('qual o meu dia mais gastao')
    expect(normalizeLensText('Raio-X / cartões')).toBe('raio x cartoes')
  })
})

describe('lensStem', () => {
  it('junta gastão, gastei e gastos na mesma raiz', () => {
    const roots = ['gastão', 'gastei', 'gastos', 'gasto', 'gastar', 'gastando', 'gastou'].map((w) =>
      lensStem(normalizeLensText(w)),
    )
    expect(new Set(roots)).toEqual(new Set(['gast']))
  })

  it('junta singular e plural', () => {
    expect(lensStem('cartao')).toBe(lensStem('cartoes'))
    expect(lensStem('lugar')).toBe(lensStem('lugares'))
    expect(lensStem('parcela')).toBe(lensStem('parcelas'))
    expect(lensStem('projecao')).toBe(lensStem('projecoes'))
    expect(lensStem('variavel')).toBe(lensStem('variaveis'))
  })

  it('não estraga palavra curta nem diminutivo', () => {
    expect(lensStem('mes')).toBe('mes')
    expect(lensStem('meses')).toBe('mes')
    expect(lensStem('dia')).toBe('dia')
    expect(lensStem('dias')).toBe('dia')
    expect(lensStem('pix')).toBe('pix')
    expect(lensStem('comida')).not.toBe('com')
    expect(lensStem('gastinhos')).not.toBe(lensStem('gastos'))
    expect(lensStem('22h')).toBe('22h')
  })
})

describe('lensWords', () => {
  it('tira as stopwords e mantém o que escolhe a tela', () => {
    expect(lensWords('qual o gráfico que dá pra eu ver qual foi o meu dia mais gastão?')).toEqual([
      'dia',
      'gastao',
    ])
    expect(isStopword('sem')).toBe(false)
    expect(isStopword('onde')).toBe(false)
    expect(lensStems('dias sem gastar')).toEqual(['dia', 'sem', 'gast'])
  })
})
