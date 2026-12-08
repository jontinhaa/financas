/**
 * Árvore de categorias de um nível (mãe → subcategorias) para listas e selects.
 * O banco garante a forma (trigger check_category_tree); aqui só organizamos.
 */
import type { TransactionKind } from '@financas/core'

import type { Category } from './types.ts'

export interface CategoryNode {
  category: Category
  children: Category[]
}

const byName = (a: Category, b: Category) => a.name.localeCompare(b.name, 'pt-BR')

/**
 * Categorias de um tipo, em árvore e em ordem alfabética.
 * Subcategoria cuja mãe não está na lista (filtrada) sobe para o primeiro nível,
 * para nada sumir da tela.
 */
export function buildCategoryTree(
  categories: readonly Category[],
  kind: TransactionKind,
): CategoryNode[] {
  const ofKind = categories.filter((c) => c.kind === kind)
  const ids = new Set(ofKind.map((c) => c.id))
  const roots = ofKind.filter((c) => c.parentId === null || !ids.has(c.parentId)).sort(byName)
  return roots.map((category) => ({
    category,
    children: ofKind.filter((c) => c.parentId === category.id).sort(byName),
  }))
}

/** Nome para exibir: "Alimentação › Delivery". */
export function categoryLabel(category: Category, all: readonly Category[]): string {
  if (category.parentId === null) return category.name
  const parent = all.find((c) => c.id === category.parentId)
  return parent === undefined ? category.name : `${parent.name} › ${category.name}`
}

/**
 * Categorias que podem ser escolhidas num lançamento: as ativas, mais a que o
 * lançamento já usa (mesmo arquivada), para a edição não perder a escolha.
 */
export function selectableCategories(
  categories: readonly Category[],
  keepId: string | null = null,
): Category[] {
  return categories.filter((c) => c.archivedAt === null || c.id === keepId)
}
