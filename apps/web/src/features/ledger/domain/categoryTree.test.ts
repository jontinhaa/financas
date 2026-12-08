import { describe, expect, it } from 'vitest'

import { buildCategoryTree, categoryLabel, selectableCategories } from './categoryTree.ts'
import type { Category } from './types.ts'

const cat = (id: string, name: string, extra: Partial<Category> = {}): Category => ({
  id,
  name,
  kind: 'expense',
  parentId: null,
  archivedAt: null,
  ...extra,
})

const food = cat('food', 'Alimentação')
const delivery = cat('delivery', 'Delivery', { parentId: 'food' })
const bakery = cat('bakery', 'Padaria', { parentId: 'food' })
const market = cat('market', 'Mercado')
const salary = cat('salary', 'Salário', { kind: 'income' })

describe('buildCategoryTree', () => {
  it('monta mãe → filhas em ordem alfabética, só do tipo pedido', () => {
    const tree = buildCategoryTree([market, bakery, salary, delivery, food], 'expense')
    expect(tree.map((n) => [n.category.name, n.children.map((c) => c.name)])).toEqual([
      ['Alimentação', ['Delivery', 'Padaria']],
      ['Mercado', []],
    ])
  })

  it('filha cuja mãe ficou de fora sobe para o primeiro nível', () => {
    const tree = buildCategoryTree([delivery, market], 'expense')
    expect(tree.map((n) => n.category.name)).toEqual(['Delivery', 'Mercado'])
  })
})

describe('categoryLabel', () => {
  it('mostra o caminho da subcategoria', () => {
    expect(categoryLabel(delivery, [food, delivery])).toBe('Alimentação › Delivery')
    expect(categoryLabel(food, [food])).toBe('Alimentação')
  })
})

describe('selectableCategories', () => {
  it('esconde as arquivadas, menos a que já está em uso', () => {
    const archived = cat('old', 'Antiga', { archivedAt: '2026-12-01T00:00:00Z' })
    expect(selectableCategories([food, archived]).map((c) => c.id)).toEqual(['food'])
    expect(selectableCategories([food, archived], 'old').map((c) => c.id)).toEqual(['food', 'old'])
  })
})
