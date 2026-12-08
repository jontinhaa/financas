/**
 * Leitor de CSV de extrato de conta.
 *
 * Perfis:
 * - Inter: linhas de título ("Extrato Conta Corrente", "Período ;...") e depois
 *   o cabeçalho "Data Lançamento;Histórico;Descrição;Valor;Saldo".
 * - Itaú: "data;lançamento;ag./origem;valor (R$);saldos (R$)", ou as três
 *   colunas "data;lançamento;valor" sem cabeçalho. Linhas "SALDO ..." não são
 *   lançamentos.
 * - Genérico: qualquer cabeçalho com uma coluna de data, uma de descrição e
 *   uma de valor.
 * O formato é reconhecido pelo conteúdo, não pelo nome do arquivo.
 */
import { parseCsvAmount } from './amount.ts'
import { normalizeText } from './normalize.ts'
import { isSkipped, toStatementRow } from './rows.ts'
import type { ImportFormat, SkippedRow, StatementRow } from './types.ts'

export interface CsvStatement {
  format: Extract<ImportFormat, 'csv_inter' | 'csv_itau' | 'csv'>
  rows: StatementRow[]
  skipped: SkippedRow[]
}

/** Divide uma linha respeitando aspas ("a;b" fica numa célula; "" é aspas). */
export function splitCsvLine(line: string, separator: string): string[] {
  const cells: string[] = []
  let cell = ''
  let quoted = false
  for (let i = 0; i < line.length; i += 1) {
    const char = line[i] ?? ''
    if (quoted) {
      if (char === '"' && line[i + 1] === '"') {
        cell += '"'
        i += 1
      } else if (char === '"') {
        quoted = false
      } else {
        cell += char
      }
    } else if (char === '"' && cell.trim() === '') {
      quoted = true
      cell = ''
    } else if (char === separator) {
      cells.push(cell.trim())
      cell = ''
    } else {
      cell += char
    }
  }
  cells.push(cell.trim())
  return cells
}

const BR_DATE = /^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/

/** "05/11/2026", "5/11/26" ou "2026-11-05" → "2026-11-05". Sem validar o dia. */
export function parseCsvDate(text: string): string | null {
  const value = text.trim()
  const iso = ISO_DATE.exec(value)
  if (iso) return value
  const br = BR_DATE.exec(value)
  if (!br) return null
  const [, d = '', m = '', y = ''] = br
  const year = y.length === 2 ? `20${y}` : y
  return `${year}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`
}

interface Layout {
  format: CsvStatement['format']
  separator: string
  /** Índice da linha do cabeçalho; -1 quando o arquivo não tem cabeçalho. */
  headerIndex: number
  date: number
  description: number[]
  amount: number
}

const HEADER_SEARCH_LINES = 30

function separatorOf(line: string): string {
  const semicolons = line.split(';').length
  const commas = line.split(',').length
  return semicolons >= commas ? ';' : ','
}

function layoutFromHeader(cells: string[], separator: string, index: number): Layout | null {
  const names = cells.map(normalizeText)
  const date = names.findIndex((n) => n.startsWith('data'))
  const amount = names.findIndex((n) => n === 'valor' || n.startsWith('valor '))
  const description = names.flatMap((n, i) =>
    i !== date && /^(historico|descricao|lancamento|estabelecimento)$/.test(n) ? [i] : [],
  )
  if (date < 0 || amount < 0 || description.length === 0) return null

  let format: Layout['format'] = 'csv'
  if (names[date] === 'data lancamento') format = 'csv_inter'
  else if (names[date] === 'data' && names.includes('lancamento')) format = 'csv_itau'
  return { format, separator, headerIndex: index, date, description, amount }
}

/** Itaú sem cabeçalho: data;lançamento;valor já na primeira linha com conteúdo. */
function headerlessItau(lines: string[]): Layout | null {
  const first = lines.find((l) => l.trim() !== '')
  if (first === undefined) return null
  const separator = separatorOf(first)
  const cells = splitCsvLine(first, separator)
  if (cells.length < 3) return null
  const [date = '', , amount = ''] = cells
  if (parseCsvDate(date) === null || parseCsvAmount(amount) === null) return null
  return { format: 'csv_itau', separator, headerIndex: -1, date: 0, description: [1], amount: 2 }
}

function findLayout(lines: string[]): Layout | null {
  for (let i = 0; i < Math.min(lines.length, HEADER_SEARCH_LINES); i += 1) {
    const line = lines[i] ?? ''
    if (line.trim() === '') continue
    const separator = separatorOf(line)
    const layout = layoutFromHeader(splitCsvLine(line, separator), separator, i)
    if (layout) return layout
  }
  return headerlessItau(lines)
}

export function looksLikeCsv(text: string): boolean {
  return findLayout(text.split(/\r?\n/)) !== null
}

export function parseCsv(text: string): CsvStatement | null {
  const lines = text.split(/\r?\n/)
  const layout = findLayout(lines)
  if (layout === null) return null

  const rows: StatementRow[] = []
  const skipped: SkippedRow[] = []
  for (let i = layout.headerIndex + 1; i < lines.length; i += 1) {
    const line = lines[i] ?? ''
    if (line.trim() === '') continue
    const cells = splitCsvLine(line, layout.separator)
    if (cells.every((c) => c === '')) continue

    const description = layout.description
      .map((index) => cells[index] ?? '')
      .filter((c) => c !== '')
      .join(' ')
    const number = i + 1
    if (normalizeText(description).startsWith('saldo')) {
      skipped.push({ line: number, reason: 'balance_line' })
      continue
    }
    const amountCell = cells[layout.amount] ?? ''
    const row = toStatementRow(
      number,
      parseCsvDate(cells[layout.date] ?? ''),
      amountCell === '' ? null : parseCsvAmount(amountCell),
      description,
    )
    if (isSkipped(row)) skipped.push(row)
    else rows.push(row)
  }
  return { format: layout.format, rows, skipped }
}
