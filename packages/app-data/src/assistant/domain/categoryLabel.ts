import type { Category } from '../../ledger/domain/types.ts'

/** "Casa › Luz" para subcategoria. */
export function categoryLabel(categories: readonly Category[]) {
  const byId = new Map(categories.map((c) => [c.id, c]))
  return (id: string): string => {
    const category = byId.get(id)
    if (category === undefined) return 'categoria apagada'
    const parent = category.parentId === null ? undefined : byId.get(category.parentId)
    return parent === undefined ? category.name : `${parent.name} › ${category.name}`
  }
}
