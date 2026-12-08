/**
 * Hash de importação (ADR 0007 e 0014): data + valor + descrição + conta, mais
 * a ordem da linha entre as iguais do mesmo arquivo.
 *
 * Sem a ordem, dois cafés de R$ 5 na mesma padaria no mesmo dia virariam um
 * só. Com ela, o primeiro é `|0` e o segundo `|1`, e reimportar o arquivo (ou
 * um período que se sobrepõe, desde que traga o dia inteiro) dá os mesmos
 * hashes. A descrição entra normalizada: mudar maiúsculas ou espaços entre
 * duas exportações não duplica nada.
 */
import { normalizeText } from './normalize.ts'
import type { StatementRow } from './types.ts'

/** SHA-256 em hexadecimal minúsculo. O navegador e o Deno usam crypto.subtle. */
export type Sha256Hex = (text: string) => Promise<string>

const HASH_VERSION = 'v1'

/** O texto que entra no SHA-256 de cada linha, na ordem das linhas. */
export function importHashInputs(accountId: string, rows: readonly StatementRow[]): string[] {
  const seen = new Map<string, number>()
  return rows.map((row) => {
    const base = [
      HASH_VERSION,
      accountId.toLowerCase(),
      row.occurredOn,
      String(row.amountCents),
      normalizeText(row.description),
    ].join('|')
    const ordinal = seen.get(base) ?? 0
    seen.set(base, ordinal + 1)
    return `${base}|${String(ordinal)}`
  })
}

export async function importHashes(
  accountId: string,
  rows: readonly StatementRow[],
  sha256Hex: Sha256Hex,
): Promise<string[]> {
  return Promise.all(importHashInputs(accountId, rows).map(sha256Hex))
}
