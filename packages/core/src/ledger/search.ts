/**
 * Busca e filtros nos lançamentos (falha H do inventário). Procura no histórico
 * inteiro: por texto sem acento, valor, tipo, conta, categoria, tag e período,
 * sozinhos ou juntos.
 */
import { normalizeText } from '../import/normalize.ts'
import { parseBRL, type Cents } from '../money.ts'
import type { LocalDate } from '../time.ts'

export type LedgerKindFilter = 'all' | 'expense' | 'income' | 'transfer'

export interface LedgerFilter {
  text: string
  kind: LedgerKindFilter
  /** Lista vazia = qualquer uma. */
  accountIds: readonly string[]
  /** `null` na lista = sem categoria. Escolher a mãe inclui as filhas (quem chama expande). */
  categoryIds: readonly (string | null)[]
  tagIds: readonly string[]
  /** Datas incluídas; null = sem limite. */
  from: LocalDate | null
  to: LocalDate | null
}

export const EMPTY_FILTER: LedgerFilter = {
  text: '',
  kind: 'all',
  accountIds: [],
  categoryIds: [],
  tagIds: [],
  from: null,
  to: null,
}

export interface SearchableRow {
  accountId: string
  categoryId: string | null
  amountCents: Cents
  occurredOn: LocalDate
  description: string
  bankDescription: string | null
  tagIds: readonly string[]
  transferId: string | null
}

export interface SearchNames {
  account: (id: string) => string
  category: (id: string) => string
  tag: (id: string) => string
}

export function isEmptyFilter(filter: LedgerFilter): boolean {
  return (
    filter.text.trim() === '' &&
    filter.kind === 'all' &&
    filter.accountIds.length === 0 &&
    filter.categoryIds.length === 0 &&
    filter.tagIds.length === 0 &&
    filter.from === null &&
    filter.to === null
  )
}

/** As linhas que passam em todos os filtros, na ordem em que vieram. */
export function searchLedger<T extends SearchableRow>(
  rows: readonly T[],
  filter: LedgerFilter,
  names: SearchNames,
): T[] {
  const accounts = new Set(filter.accountIds)
  const categories = new Set(filter.categoryIds)
  const tags = new Set(filter.tagIds)
  const terms = termsOf(filter.text)
  // Nome de conta, categoria e tag se repete em milhares de linhas: normaliza uma vez.
  const plain = new Map<string, string>()
  const plainName = (kind: string, id: string, name: string) => {
    const key = `${kind}:${id}`
    let text = plain.get(key)
    if (text === undefined) plain.set(key, (text = normalizeText(name)))
    return text
  }

  return rows.filter((row) => {
    if (filter.from !== null && row.occurredOn < filter.from) return false
    if (filter.to !== null && row.occurredOn > filter.to) return false
    if (!matchesKind(row, filter.kind)) return false
    if (accounts.size > 0 && !accounts.has(row.accountId)) return false
    if (categories.size > 0 && (row.transferId !== null || !categories.has(row.categoryId)))
      return false
    if (tags.size > 0 && !row.tagIds.some((id) => tags.has(id))) return false
    if (terms.length === 0) return true

    const haystack = [
      normalizeText(row.description),
      row.bankDescription === null ? '' : normalizeText(row.bankDescription),
      plainName('conta', row.accountId, names.account(row.accountId)),
      row.categoryId === null
        ? ''
        : plainName('categoria', row.categoryId, names.category(row.categoryId)),
      ...row.tagIds.map((id) => plainName('tag', id, names.tag(id))),
    ].join(' ')
    return terms.every((term) => haystack.includes(term.text) || matchesAmount(row, term.amount))
  })
}

function matchesKind(row: SearchableRow, kind: LedgerKindFilter): boolean {
  switch (kind) {
    case 'all':
      return true
    case 'transfer':
      return row.transferId !== null
    case 'expense':
      return row.transferId === null && row.amountCents < 0
    case 'income':
      return row.transferId === null && row.amountCents > 0
  }
}

interface Term {
  text: string
  /** O termo lido como valor em reais; null = não é número. */
  amount: { cents: Cents; exact: boolean } | null
}

function termsOf(text: string): Term[] {
  return text
    .replace(/R\$\s*/gi, '')
    .split(/\s+/)
    .flatMap((word) => {
      const plain = normalizeText(word)
      if (plain === '') return []
      const cents = parseBRL(word)
      return [
        {
          text: plain,
          // "32" acha 32,00 e 32,50; "32,50" acha só 32,50.
          amount:
            cents === null ? null : { cents: Math.abs(cents), exact: /[,.]\d{2}$/.test(word) },
        },
      ]
    })
}

function matchesAmount(row: SearchableRow, amount: Term['amount']): boolean {
  if (amount === null) return false
  const value = Math.abs(row.amountCents)
  return amount.exact ? value === amount.cents : value >= amount.cents && value < amount.cents + 100
}
