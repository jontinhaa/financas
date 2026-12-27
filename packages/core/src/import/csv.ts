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
 *   uma de valor, ou uma de crédito e outra de débito.
 * - Fatura de cartão (ADR 0051): "date,title,amount" do Nubank, ou um cabeçalho
 *   que só fatura tem, como parcela ou final do cartão.
 * O formato é reconhecido pelo conteúdo, não pelo nome do arquivo.
 */
import { parseCsvAmount, parseOfxAmount } from './amount.ts'
import { sumCents } from '../money.ts'
import { normalizeText } from './normalize.ts'
import { isSkipped, toStatementRow } from './rows.ts'
import type { ImportFormat, SkippedRow, StatementKind, StatementRow } from './types.ts'

export interface CsvStatement {
  format: Extract<ImportFormat, 'csv_inter' | 'csv_itau' | 'csv'>
  /** O que o cabeçalho deixa saber; sem sinal de cartão, é extrato. */
  kind: StatementKind
  /** Como a compra vem no arquivo. O Nubank põe a compra positiva; os outros não dizem. */
  purchases: PurchaseSign
  rows: StatementRow[]
  skipped: SkippedRow[]
}

export type PurchaseSign = 'positive' | 'negative' | 'unknown'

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
  /** Coluna única de valor, ou uma para o que entra e outra para o que sai. */
  amount: number | { credit: number; debit: number }
  kind: StatementKind
  purchases: PurchaseSign
}

const HEADER_SEARCH_LINES = 30

/** Colunas que extrato de conta não tem. */
const CARD_ONLY = /^(parcelas?|estabelecimento|portador|nome no cartao|final do cartao|cartao)$/

/** "32.50": arquivo com ponto decimal, como os do Nubank. No Brasil, milhar tem 3 casas. */
const DOT_DECIMAL = /^[+-]?\d+(\.\d{1,2})?$/

function separatorOf(line: string): string {
  const semicolons = line.split(';').length
  const commas = line.split(',').length
  return semicolons >= commas ? ';' : ','
}

function layoutFromHeader(cells: string[], separator: string, index: number): Layout | null {
  const names = cells.map(normalizeText)
  const date = names.findIndex((n) => n.startsWith('data') || n === 'date')
  // "Valor (em US$)" é informação da compra fora do país; a fatura cobra em reais.
  const single = names.findIndex(
    (n) => (n === 'valor' || n === 'amount' || n.startsWith('valor ')) && !/\busd?\b/.test(n),
  )
  const credit = names.findIndex((n) => /^(credito|entrada)s?\b/.test(n))
  const debit = names.findIndex((n) => /^(debito|saida)s?\b/.test(n))
  const amount = single < 0 && credit >= 0 && debit >= 0 ? { credit, debit } : single
  const description = names.flatMap((n, i) =>
    i !== date && /^(historico|descricao|lancamento|estabelecimento|title|titulo)$/.test(n)
      ? [i]
      : [],
  )
  if (date < 0 || (typeof amount === 'number' && amount < 0) || description.length === 0)
    return null

  let format: Layout['format'] = 'csv'
  if (names[date] === 'data lancamento') format = 'csv_inter'
  else if (names[date] === 'data' && names.includes('lancamento')) format = 'csv_itau'
  const nubankCard = names[date] === 'date' && names.includes('title')
  const card = names.some((n) => CARD_ONLY.test(n)) || nubankCard
  return {
    // Só o formato genérico serve para fatura: os outros são o extrato daquele banco.
    format: card ? 'csv' : format,
    separator,
    headerIndex: index,
    date,
    description,
    amount,
    kind: card ? 'credit_card' : 'bank',
    // Com crédito e débito separados, a coluna já diz o que saiu.
    purchases: nubankCard ? 'positive' : typeof amount === 'number' ? 'unknown' : 'negative',
  }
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
  return {
    format: 'csv_itau',
    separator,
    headerIndex: -1,
    date: 0,
    description: [1],
    amount: 2,
    kind: 'bank',
    purchases: 'unknown',
  }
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

  const table = lines
    .slice(layout.headerIndex + 1)
    .map((line) => (line.trim() === '' ? [] : splitCsvLine(line, layout.separator)))
  const { amount } = layout
  const amountCells = table.flatMap((cells) =>
    (typeof amount === 'number' ? [amount] : [amount.credit, amount.debit]).flatMap(
      (index) => cells[index] ?? [],
    ),
  )
  const filled = amountCells.filter((c) => c !== '')
  const dots = filled.every((c) => DOT_DECIMAL.test(c)) && filled.some((c) => c.includes('.'))
  const read = (cell: string): number | null =>
    cell === '' ? null : dots ? parseOfxAmount(cell) : parseCsvAmount(cell)
  const centsOf = (cells: readonly string[]): number | null => {
    if (typeof amount === 'number') return read(cells[amount] ?? '')
    const credit = cells[amount.credit] ?? ''
    const debit = cells[amount.debit] ?? ''
    const [into, out] = [read(credit), read(debit)]
    // Uma das duas preenchida e ilegível: a linha fica de fora, em vez de entrar pela metade.
    if ((credit !== '' && into === null) || (debit !== '' && out === null)) return null
    // O débito vem ora com sinal, ora sem: a coluna já diz que saiu.
    return sumCents([Math.abs(into ?? 0), -Math.abs(out ?? 0)])
  }

  const rows: StatementRow[] = []
  const skipped: SkippedRow[] = []
  for (const [index, cells] of table.entries()) {
    if (cells.every((c) => c === '')) continue

    const description = layout.description
      .map((index) => cells[index] ?? '')
      .filter((c) => c !== '')
      .join(' ')
    const number = layout.headerIndex + index + 2
    if (normalizeText(description).startsWith('saldo')) {
      skipped.push({ line: number, reason: 'balance_line' })
      continue
    }
    const row = toStatementRow(
      number,
      parseCsvDate(cells[layout.date] ?? ''),
      centsOf(cells),
      description,
    )
    if (isSkipped(row)) skipped.push(row)
    else rows.push(row)
  }
  return { format: layout.format, kind: layout.kind, purchases: layout.purchases, rows, skipped }
}
