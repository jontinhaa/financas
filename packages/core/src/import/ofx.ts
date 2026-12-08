/**
 * Leitor de OFX 1.x (SGML, sem tag de fechamento nas folhas) e 2.x (XML).
 *
 * Não é um parser SGML completo: lê cada `<STMTTRN>` e as folhas dele
 * (`<TAG>valor`), que é o que os bancos brasileiros exportam. O resto do
 * arquivo (número da conta, agência, saldo) é ignorado de propósito: não vai
 * para o banco de dados (ADR 0014).
 */
import { toLocalDate, type LocalDate } from '../time.ts'
import { parseOfxAmount } from './amount.ts'
import { isSkipped, toStatementRow } from './rows.ts'
import type { SkippedRow, StatementRow } from './types.ts'

export interface OfxStatement {
  kind: 'bank' | 'credit_card'
  rows: StatementRow[]
  skipped: SkippedRow[]
}

export function looksLikeOfx(text: string): boolean {
  const head = text.slice(0, 4096)
  return /OFXHEADER\s*[:=]/i.test(head) || /<OFX>/i.test(head)
}

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
}

function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, name: string) => {
    if (name.startsWith('#')) {
      const code =
        name[1] === 'x' || name[1] === 'X'
          ? Number.parseInt(name.slice(2), 16)
          : Number.parseInt(name.slice(1), 10)
      return Number.isInteger(code) && code > 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : whole
    }
    return ENTITIES[name.toLowerCase()] ?? whole
  })
}

const OFX_DATE =
  /^(\d{4})(\d{2})(\d{2})(?:(\d{2})(\d{2})(\d{2})?(?:\.\d+)?)?\s*(?:\[\s*([+-]?\d+(?:\.\d+)?)\s*(?::[^\]]*)?\])?/

/**
 * Data do OFX ("20261205", "20261205100000[-3:BRT]") como data civil de Belém.
 * Com hora e fuso declarados, converte o instante para Belém: 02h em GMT do
 * dia 6 é 23h do dia 5 aqui. Sem fuso, os bancos mandam a data local: vale
 * a data escrita. Meia-noite em ponto (000000) também vale a data escrita:
 * é como os bancos marcam "só a data", às vezes com um fuso qualquer
 * ([0:GMT]), e converter jogaria o lançamento para o dia anterior.
 */
export function parseOfxDate(text: string): LocalDate | null {
  const match = OFX_DATE.exec(text.trim())
  if (!match) return null
  const [, y = '', mo = '', d = '', h, mi, s, offset] = match
  const civil = `${y}-${mo}-${d}`
  if (h === undefined || offset === undefined) return civil
  if (Number(h) === 0 && Number(mi ?? '0') === 0 && Number(s ?? '0') === 0) {
    return validCivil(y, mo, d) ? civil : null
  }
  const offsetMinutes = Math.round(Number(offset) * 60)
  if (!Number.isFinite(offsetMinutes) || Math.abs(offsetMinutes) > 14 * 60) return civil
  const utc =
    Date.UTC(Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi ?? '0'), Number(s ?? '0')) -
    offsetMinutes * 60_000
  const instant = new Date(utc)
  if (Number.isNaN(instant.getTime())) return null
  // Data inexistente (30/02) não pode "rolar" para março pela conversão.
  if (!validCivil(y, mo, d)) return null
  return toLocalDate(instant)
}

function validCivil(y: string, mo: string, d: string): boolean {
  return new Date(Date.UTC(Number(y), Number(mo) - 1, Number(d))).getUTCDate() === Number(d)
}

function leaves(block: string): Map<string, string> {
  const values = new Map<string, string>()
  for (const match of block.matchAll(/<([A-Za-z0-9.]+)>([^<\r\n]*)/g)) {
    const tag = (match[1] ?? '').toUpperCase()
    const value = decodeEntities((match[2] ?? '').trim())
    if (!values.has(tag) && value !== '') values.set(tag, value)
  }
  return values
}

/** Número da linha de cada posição, contando uma vez só (posições em ordem). */
function lineCounter(text: string): (index: number) => number {
  let position = 0
  let line = 1
  return (index) => {
    for (; position < index; position += 1) if (text.charCodeAt(position) === 10) line += 1
    return line
  }
}

/** Descrição: o MEMO, que costuma trazer o texto completo; sem ele, o NAME. */
function describe(values: Map<string, string>): string {
  const memo = values.get('MEMO') ?? ''
  const name = values.get('NAME') ?? ''
  if (memo === '') return name
  if (name === '' || memo.toLowerCase().includes(name.toLowerCase())) return memo
  return `${name} ${memo}`
}

export function parseOfx(text: string): OfxStatement {
  const kind = /<(CCSTMTRS|CREDITCARDMSGSRSV1)>/i.test(text) ? 'credit_card' : 'bank'
  const rows: StatementRow[] = []
  const skipped: SkippedRow[] = []

  const opener = /<STMTTRN>/gi
  const starts = [...text.matchAll(opener)].map((m) => m.index)
  const lineAt = lineCounter(text)
  starts.forEach((start, i) => {
    const next = starts[i + 1] ?? text.length
    let block = text.slice(start, next)
    const close = /<\/(STMTTRN|BANKTRANLIST)>/i.exec(block)
    if (close) block = block.slice(0, close.index)

    const values = leaves(block)
    const line = lineAt(start)
    const date = values.get('DTPOSTED')
    const amount = values.get('TRNAMT')
    const row = toStatementRow(
      line,
      date === undefined ? null : parseOfxDate(date),
      amount === undefined ? null : parseOfxAmount(amount),
      describe(values),
    )
    if (isSkipped(row)) skipped.push(row)
    else rows.push(row)
  })

  return { kind, rows, skipped }
}
