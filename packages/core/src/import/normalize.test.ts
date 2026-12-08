import { describe, expect, it } from 'vitest'

import { normalizeText, ruleHaystack, ruleKeyOf } from './normalize.ts'

describe('normalizeText', () => {
  it('tira acento, pontuação e caixa', () => {
    expect(normalizeText('  PIX Enviado: "Açougue  Boi-Bom"  ')).toBe('pix enviado acougue boi bom')
  })
})

describe('ruleKeyOf', () => {
  it.each([
    ['PIX ENVIADO 10/11 AÇOUGUE BOI BOM', 'acougue boi bom'],
    ['Pix enviado: "Cp :18236120-Restaurante Sabor & Arte"', 'restaurante sabor arte'],
    ['Compra no debito - Mercado Bom Preço', 'mercado bom preco'],
    ['UBER *TRIP SAO PAULO BR', 'uber trip sao'],
    ['PAG*JoseDaSilva', 'josedasilva'],
    ['Padaria S Sol', 'padaria sol'],
    ['TED RECEBIDA EMPRESA FICTICIA LTDA', 'empresa ficticia ltda'],
  ])('%s → %s', (description, key) => {
    expect(ruleKeyOf(description)).toBe(key)
  })

  it('sem nada que identifique o lugar, não há chave', () => {
    expect(ruleKeyOf('PIX ENVIADO 123456')).toBeNull()
    expect(ruleKeyOf('Pix')).toBeNull()
    expect(ruleKeyOf('')).toBeNull()
  })
})

describe('ruleHaystack', () => {
  it('tem espaço nas pontas e as mesmas palavras da chave', () => {
    expect(ruleHaystack('Padaria S Sol 05/11')).toBe(' padaria sol ')
  })

  it('a chave sempre está contida no próprio texto', () => {
    for (const d of [
      'PIX ENVIADO 10/11 AÇOUGUE BOI BOM',
      'UBER *TRIP SAO PAULO BR',
      'Padaria S Sol',
    ]) {
      expect(ruleHaystack(d)).toContain(` ${ruleKeyOf(d) ?? ''} `)
    }
  })
})
