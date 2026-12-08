import { describe, expect, it } from 'vitest'

import { suggestCategory, type CategoryRule, type RuleCategory } from './rules.ts'

const categories: RuleCategory[] = [
  { id: 'mercado', kind: 'expense', archivedAt: null },
  { id: 'padaria', kind: 'expense', archivedAt: null },
  { id: 'reembolso', kind: 'income', archivedAt: null },
  { id: 'velha', kind: 'expense', archivedAt: '2026-01-01T00:00:00Z' },
]

const rule = (
  pattern: string,
  categoryId: string,
  hits = 1,
  updatedAt = '2026-11-01T00:00:00Z',
): CategoryRule => ({
  pattern,
  categoryId,
  hits,
  updatedAt,
})

describe('suggestCategory', () => {
  it('acha a regra pela palavra inteira, ignorando acento e números', () => {
    const rules = [rule('mercado bom preco', 'mercado')]
    expect(
      suggestCategory('Compra no debito 20/11 - Mercado Bom Preço', -8990, rules, categories),
    ).toBe('mercado')
  })

  it('não casa pedaço de palavra', () => {
    expect(suggestCategory('Solaris', -100, [rule('sol', 'padaria')], categories)).toBeNull()
  })

  it('o padrão mais longo vence', () => {
    const rules = [rule('padaria', 'padaria', 50), rule('padaria do mercado', 'mercado')]
    expect(suggestCategory('PADARIA DO MERCADO CENTRAL', -100, rules, categories)).toBe('mercado')
  })

  it('no empate de tamanho, vence a mais usada e depois a mais recente', () => {
    const used = [rule('loja', 'padaria', 1), rule('loja', 'mercado', 5)]
    expect(suggestCategory('loja', -1, used, categories)).toBe('mercado')
    const recent = [rule('loja', 'padaria', 1, '2026-11-02T00:00:00Z'), rule('loja', 'mercado', 1)]
    expect(suggestCategory('loja', -1, recent, categories)).toBe('padaria')
  })

  it('só sugere categoria do mesmo tipo do valor', () => {
    const rules = [rule('mercado bom preco', 'mercado')]
    expect(suggestCategory('Estorno Mercado Bom Preço', 8990, rules, categories)).toBeNull()
    const income = [...rules, rule('mercado bom preco', 'reembolso')]
    expect(suggestCategory('Estorno Mercado Bom Preço', 8990, income, categories)).toBe('reembolso')
  })

  it('ignora categoria arquivada ou que não existe mais', () => {
    const rules = [rule('loja', 'velha', 9), rule('loja', 'sumiu', 9)]
    expect(suggestCategory('loja', -1, rules, categories)).toBeNull()
  })
})
