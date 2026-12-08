/**
 * Das linhas lidas pelo core às linhas que vão para o banco: hash de
 * importação e categoria sugerida pelas regras. Toda a regra está no core;
 * aqui só juntamos as peças.
 */
import { importHashes, suggestCategory, type Sha256Hex, type StatementRow } from '@financas/core'

import type { Category, CategoryRule, ImportRowInput } from '../../ledger/domain/types.ts'

/** Categoria sugerida para cada linha (null = sem sugestão), na ordem das linhas. */
export function suggestionsFor(
  rows: readonly StatementRow[],
  rules: readonly CategoryRule[],
  categories: readonly Category[],
): (string | null)[] {
  if (rules.length === 0) return rows.map(() => null)
  return rows.map((r) => suggestCategory(r.description, r.amountCents, rules, categories))
}

export async function buildImportRows(
  accountId: string,
  rows: readonly StatementRow[],
  suggestions: readonly (string | null)[],
  sha256Hex: Sha256Hex,
): Promise<ImportRowInput[]> {
  const hashes = await importHashes(accountId, rows, sha256Hex)
  return rows.map((row, i) => ({
    occurredOn: row.occurredOn,
    amountCents: row.amountCents,
    description: row.description,
    importHash: hashes[i] ?? '',
    categoryId: suggestions[i] ?? null,
  }))
}
