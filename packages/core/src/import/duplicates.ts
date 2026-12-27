/**
 * Possível duplicado entre um lançamento importado e um que a pessoa já tinha
 * lançado à mão (ou pelo bot): o hash não pega esse caso, porque a descrição
 * do banco ("PIX ENVIADO PADARIA SOL") não é a que a pessoa digitou
 * ("pão"). O app só avisa na revisão; quem decide é a pessoa.
 */
import type { Cents } from '../money.ts'
import { addDays, type LocalDate } from '../time.ts'
import { normalizeText } from './normalize.ts'

/** Até quantos dias de diferença ainda conta como o mesmo gasto. */
export const DUPLICATE_WINDOW_DAYS = 3

export interface DuplicateCandidate {
  id: string
  accountId: string
  amountCents: Cents
  occurredOn: LocalDate
}

/**
 * Onde procurar os manuais que podem repetir os importados: as contas deles e
 * o período deles com folga de 3 dias para cada lado. null = nada a procurar.
 */
export function duplicateSearchWindow(
  imported: readonly DuplicateCandidate[],
): { accountIds: string[]; from: LocalDate; to: LocalDate } | null {
  if (imported.length === 0) return null
  const dates = imported.map((t) => t.occurredOn).sort()
  return {
    accountIds: [...new Set(imported.map((t) => t.accountId))].sort(),
    from: addDays(dates[0] ?? '', -DUPLICATE_WINDOW_DAYS),
    to: addDays(dates.at(-1) ?? '', DUPLICATE_WINDOW_DAYS),
  }
}

function dayNumber(date: LocalDate): number {
  const [y = 0, m = 1, d = 1] = date.split('-').map(Number)
  return Date.UTC(y, m - 1, d) / 86_400_000
}

/**
 * Para cada importado, o lançamento manual mais parecido: mesma conta, mesmo
 * valor e até 3 dias de diferença. Cada manual serve a um importado só (dois
 * cafés importados não apontam para o mesmo café lançado à mão). Os pares de
 * menor distância em dias são escolhidos primeiro.
 */
export function findLikelyManualDuplicates(
  imported: readonly DuplicateCandidate[],
  manual: readonly DuplicateCandidate[],
): Map<string, string> {
  const pairs: { importedId: string; manualId: string; distance: number }[] = []
  for (const a of imported) {
    for (const b of manual) {
      if (a.accountId !== b.accountId || a.amountCents !== b.amountCents) continue
      const distance = Math.abs(dayNumber(a.occurredOn) - dayNumber(b.occurredOn))
      if (distance <= DUPLICATE_WINDOW_DAYS) {
        pairs.push({ importedId: a.id, manualId: b.id, distance })
      }
    }
  }
  pairs.sort(
    (x, y) =>
      x.distance - y.distance ||
      x.importedId.localeCompare(y.importedId) ||
      x.manualId.localeCompare(y.manualId),
  )

  const result = new Map<string, string>()
  const usedManual = new Set<string>()
  for (const pair of pairs) {
    if (result.has(pair.importedId) || usedManual.has(pair.manualId)) continue
    result.set(pair.importedId, pair.manualId)
    usedManual.add(pair.manualId)
  }
  return result
}

/**
 * Linhas do arquivo que parecem já ter entrado por outro extrato com o texto
 * diferente (falhas GG e LL): mesmo dia e mesmo valor na conta, sobrando depois de
 * casar as de texto igual, que o hash já segura. Devolve as posições no arquivo.
 */
export function findChangedRepeats(
  rows: readonly { occurredOn: LocalDate; amountCents: Cents; description: string }[],
  existing: readonly {
    occurredOn: LocalDate
    amountCents: Cents
    description: string
    bankDescription: string | null
  }[],
): number[] {
  const free = new Map<string, string[]>()
  for (const row of existing) {
    const key = `${row.occurredOn}|${String(row.amountCents)}`
    const text = normalizeText(row.bankDescription ?? row.description)
    const list = free.get(key)
    if (list === undefined) free.set(key, [text])
    else list.push(text)
  }
  const left: { index: number; key: string }[] = []
  rows.forEach((row, index) => {
    const key = `${row.occurredOn}|${String(row.amountCents)}`
    const list = free.get(key)
    if (list === undefined) return
    const same = list.indexOf(normalizeText(row.description))
    if (same === -1) left.push({ index, key })
    else list.splice(same, 1)
  })
  return left.flatMap(({ index, key }) => (free.get(key)?.pop() === undefined ? [] : [index]))
}
