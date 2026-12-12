import { describe, expect, it } from 'vitest'

import { smallTalkOf } from './smallTalk.ts'

describe('smallTalkOf', () => {
  it('cumprimento', () => {
    expect(smallTalkOf('oi')).toBe('greeting')
    expect(smallTalkOf('Olá, Financin!')).toBe('greeting')
    expect(smallTalkOf('bom dia')).toBe('greeting')
    expect(smallTalkOf('e aí, tudo bem?')).toBe('greeting')
  })

  it('pedido de ajuda', () => {
    expect(smallTalkOf('ajuda')).toBe('help')
    expect(smallTalkOf('o que você faz?')).toBe('help')
    expect(smallTalkOf('oi, como funciona?')).toBe('help')
    expect(smallTalkOf('quem é você')).toBe('help')
  })

  it('agradecimento', () => {
    expect(smallTalkOf('valeu')).toBe('thanks')
    expect(smallTalkOf('Obrigado!')).toBe('thanks')
    expect(smallTalkOf('muito obrigada')).toBe('thanks')
  })

  it('lançamento e pergunta de dinheiro não são conversa miúda', () => {
    expect(smallTalkOf('almoço 32 inter')).toBeNull()
    expect(smallTalkOf('quanto gastei com mercado esse mês?')).toBeNull()
    expect(smallTalkOf('show 150 ingresso')).toBeNull()
    expect(smallTalkOf('oi tudo bem eu queria saber quanto gastei com mercado')).toBeNull()
    expect(smallTalkOf('   ')).toBeNull()
  })
})
