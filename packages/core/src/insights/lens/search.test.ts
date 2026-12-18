import { describe, expect, it } from 'vitest'

import { CATALOG } from '../catalog.ts'
import { exactLocalMatch, queryTerms, searchCatalog } from './search.ts'

const top = (question: string, n = 3): string[] =>
  searchCatalog(question, CATALOG)
    .slice(0, n)
    .map((entry) => entry.id)

describe('searchCatalog', () => {
  it('acha o dia mais gastão pela pergunta do pedido', () => {
    const ids = top('qual o gráfico que dá pra eu ver qual foi o meu dia mais gastão?')
    expect(ids.some((id) => id === 'calendario-de-calor' || id === 'recordes')).toBe(true)
  })

  it('entende gíria pelo dicionário', () => {
    expect(top('dia q eu mais torrei grana')).toContain('calendario-de-calor')
    expect(top('meu fds sai muito salgado?')).toContain('fim-de-semana')
  })

  it('entende erro de digitação', () => {
    expect(top('ver fatrua do cartao')).toContain('fatura')
    expect(top('saldo das cotnas')).toContain('saldo-bancos')
  })

  it('corta no limite e não inventa tela', () => {
    expect(searchCatalog('a que horas eu mais gasto?', CATALOG).length).toBeGreaterThan(12)
    expect(searchCatalog('a que horas eu mais gasto?', CATALOG, 12)).toHaveLength(12)
    expect(searchCatalog('cotação do dólar hoje', CATALOG)).toEqual([])
    expect(searchCatalog('', CATALOG)).toEqual([])
  })

  it('sinônimo pesa menos que a palavra escrita', () => {
    const terms = queryTerms('quanto torrei', CATALOG)
    expect(terms.get('torr')).toBe(1)
    expect(terms.get('gast')).toBe(0.5)
  })
})

describe('exactLocalMatch', () => {
  it('só vale quando a pergunta é um exemplo do catálogo', () => {
    expect(exactLocalMatch('Ver a fatura do cartão!', CATALOG)?.id).toBe('fatura')
    expect(exactLocalMatch('ver a fatura do cartão de crédito', CATALOG)).toBeNull()
    expect(exactLocalMatch('   ', CATALOG)).toBeNull()
  })
})
