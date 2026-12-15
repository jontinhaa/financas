import { describe, expect, it } from 'vitest'

import { parseBeforeBuying } from './phrase.ts'

const ACCOUNTS = [
  { id: 'inter', name: 'Inter' },
  { id: 'nubank', name: 'Nubank' },
  { id: 'itau', name: 'Itaú' },
  { id: 'cartao-inter', name: 'Cartão Inter' },
]

const parse = (text: string) => parseBeforeBuying(text, ACCOUNTS)

describe('parseBeforeBuying: simulação', () => {
  it('entende a pergunta completa', () => {
    expect(parse('posso comprar um celular de 2.400 em 10x no nubank?')).toEqual({
      kind: 'purchase',
      item: 'celular',
      totalCents: 240000,
      installments: 10,
      cashCents: null,
      discountBp: null,
      account: { kind: 'one', accountId: 'nubank' },
    })
  })

  it('"cabe" sem parcelas é à vista', () => {
    expect(parse('cabe um fone de 300?')).toMatchObject({
      kind: 'purchase',
      item: 'fone',
      totalCents: 30000,
      installments: null,
      account: { kind: 'none' },
    })
  })

  it('"em 12 vezes" e "2,4 mil"', () => {
    expect(parse('dá pra comprar uma TV de 2,4 mil em 12 vezes')).toMatchObject({
      item: 'TV',
      totalCents: 240000,
      installments: 12,
    })
  })

  it('"10x de 240" é o valor da parcela', () => {
    expect(parse('posso comprar um sofá em 10x de 240?')).toMatchObject({
      totalCents: 240000,
      installments: 10,
    })
  })

  it('à vista ou parcelado', () => {
    expect(parse('à vista 2200 ou 10x de 240?')).toMatchObject({
      kind: 'purchase',
      item: '',
      cashCents: 220000,
      totalCents: 240000,
      installments: 10,
    })
  })

  it('desconto à vista em porcentagem', () => {
    expect(
      parse('posso comprar um sofá de 3000 em 10x ou à vista com 8% de desconto?'),
    ).toMatchObject({
      item: 'sofá',
      totalCents: 300000,
      installments: 10,
      cashCents: null,
      discountBp: 800,
    })
  })

  it('sem preço continua sendo simulação (quem chama pede o preço)', () => {
    expect(parse('posso comprar um celular?')).toMatchObject({ kind: 'purchase', totalCents: null })
  })

  it('o nome mais completo da conta vence; dois nomes soltos são ambíguos', () => {
    expect(parse('posso comprar um fone de 300 no cartão inter')).toMatchObject({
      account: { kind: 'one', accountId: 'cartao-inter' },
    })
    expect(parse('posso comprar um fone de 300 no nubank ou itaú')).toMatchObject({
      account: { kind: 'ambiguous' },
    })
  })
})

describe('parseBeforeBuying: geladeira', () => {
  it('"quero" guarda o desejo', () => {
    expect(parse('quero um fone bluetooth de 300')).toEqual({
      kind: 'wish',
      title: 'fone bluetooth',
      amountCents: 30000,
      installments: null,
      account: { kind: 'none' },
    })
  })

  it('"geladeira:" também guarda', () => {
    expect(parse('geladeira: tênis 450')).toMatchObject({
      kind: 'wish',
      title: 'tênis',
      amountCents: 45000,
    })
  })

  it('sem preço, o desejo vem sem valor', () => {
    expect(parse('quero uma bicicleta')).toMatchObject({
      kind: 'wish',
      title: 'bicicleta',
      amountCents: null,
    })
  })

  it('número no nome não vira preço', () => {
    expect(parse('quero um air max 90 de 450')).toMatchObject({
      kind: 'wish',
      title: 'air max 90',
      amountCents: 45000,
    })
    expect(parse('posso comprar um iphone 15 de 5000 em 10x?')).toMatchObject({
      kind: 'purchase',
      item: 'iphone 15',
      totalCents: 500000,
      installments: 10,
    })
  })

  it('"10x de 240" no desejo guarda o total', () => {
    expect(parse('quero um celular 10x de 240')).toMatchObject({
      kind: 'wish',
      title: 'celular',
      amountCents: 240000,
      installments: 10,
    })
  })

  it('"geladeira" sem dois-pontos e "quero pagar" seguem para o lançamento', () => {
    expect(parse('geladeira nova 2000 casas bahia')).toBeNull()
    expect(parse('quero pagar 50 de luz')).toBeNull()
  })

  it('"quero saber" não é desejo', () => {
    expect(parse('quero saber quanto gastei com mercado')).toBeNull()
    expect(parse('quero')).toBeNull()
  })
})

describe('parseBeforeBuying: o resto segue para o lançamento', () => {
  it('lançamento e pergunta comuns não são pegos', () => {
    expect(parse('almoço 32 inter')).toBeNull()
    expect(parse('quanto gastei com mercado?')).toBeNull()
    expect(parse('comprei um fone de 300')).toBeNull()
    expect(parse('')).toBeNull()
  })
})
