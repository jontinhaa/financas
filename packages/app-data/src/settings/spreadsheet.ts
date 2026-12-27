/**
 * Os lançamentos numa planilha (ADR 0054): sai do mesmo pacote da exportação completa,
 * com a mesma conferência de 2FA e o mesmo registro. Ponto e vírgula, vírgula nos
 * centavos e data brasileira: é como o Excel e o Google Planilhas em português abrem.
 */
import { centsToInput } from '../lib/format.ts'

interface Row {
  id: string
  account_id: string
  category_id: string | null
  amount_cents: number
  occurred_on: string
  description: string
  transfer_id: string | null
}
interface Named {
  id: string
  name: string
  parent_id?: string | null
}

const HEAD = ['Data', 'Descrição', 'Valor', 'Tipo', 'Conta', 'Categoria', 'Subcategoria', 'Tags']
/** Sem esta marca, o Excel troca os acentos. */
const BOM = '\uFEFF'

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null

const isNamed = (v: unknown): v is Named =>
  isRecord(v) && typeof v.id === 'string' && typeof v.name === 'string'

const isRow = (v: unknown): v is Row =>
  isRecord(v) &&
  typeof v.id === 'string' &&
  typeof v.account_id === 'string' &&
  Number.isInteger(v.amount_cents) &&
  typeof v.occurred_on === 'string' &&
  typeof v.description === 'string'

const isLink = (v: unknown): v is { transaction_id: string; tag_id: string } =>
  isRecord(v) && typeof v.transaction_id === 'string' && typeof v.tag_id === 'string'

/** null = a exportação não tem o formato esperado: melhor falhar do que entregar faltando. */
function listOf<T>(data: Record<string, unknown>, key: string, is: (v: unknown) => v is T) {
  const list = data[key]
  return Array.isArray(list) && list.every(is) ? list : null
}

/** Texto que começa como fórmula vira só texto: descrição vem do banco e de terceiros. */
const safe = (text: string) => (/^[\s]*[=+\-@\t\r]/.test(text) ? `'${text}` : text)
const cell = (text: string) => (/[";\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text)

export function transactionsCsv(exported: unknown): string | null {
  if (!isRecord(exported)) return null
  const rows = listOf(exported, 'transactions', isRow)
  const accounts = listOf(exported, 'accounts', isNamed)
  const categories = listOf(exported, 'categories', isNamed)
  const tags = listOf(exported, 'tags', isNamed)
  const links = listOf(exported, 'transaction_tags', isLink)
  if (rows === null || accounts === null || categories === null || tags === null || links === null)
    return null
  const accountName = new Map(accounts.map((a) => [a.id, a.name]))
  const category = new Map(categories.map((c) => [c.id, c]))
  const tagName = new Map(tags.map((t) => [t.id, t.name]))
  const tagsOf = new Map<string, string[]>()
  for (const { transaction_id: id, tag_id: tag } of links) {
    tagsOf.set(id, [...(tagsOf.get(id) ?? []), tagName.get(tag) ?? ''])
  }
  const lines = rows.map((row) => {
    const own = row.category_id === null ? undefined : category.get(row.category_id)
    const parent = own?.parent_id == null ? undefined : category.get(own.parent_id)
    const texts = [
      row.description,
      accountName.get(row.account_id) ?? '',
      (parent ?? own)?.name ?? '',
      parent === undefined ? '' : (own?.name ?? ''),
      (tagsOf.get(row.id) ?? []).join(', '),
    ].map(safe)
    const [description = '', account = '', main = '', sub = '', marks = ''] = texts
    const kind =
      row.transfer_id !== null ? 'Transferência' : row.amount_cents < 0 ? 'Gasto' : 'Entrada'
    const [year = '', month = '', day = ''] = row.occurred_on.split('-')
    return [
      `${day}/${month}/${year}`,
      description,
      centsToInput(row.amount_cents),
      kind,
      account,
      main,
      sub,
      marks,
    ]
  })
  return BOM + [HEAD, ...lines].map((line) => line.map(cell).join(';')).join('\r\n') + '\r\n'
}
