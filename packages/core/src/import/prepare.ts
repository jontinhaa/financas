/**
 * Do arquivo às linhas prontas para importar (ADR 0014). Roda no aparelho:
 * os bytes nunca saem dele, só as linhas lidas.
 */
import { summarize, type PeriodSummary } from '../ledger/transaction.ts'
import type { LocalDate } from '../time.ts'
import { detectCharset, stripBom } from './charset.ts'
import { parseCsv, type PurchaseSign } from './csv.ts'
import { normalizeText } from './normalize.ts'
import { looksLikeOfx, parseOfx } from './ofx.ts'
import type {
  ImportError,
  ImportFormat,
  ImportPlatform,
  SkippedRow,
  StatementKind,
  StatementRow,
} from './types.ts'

/** 5 MB: um ano de extrato em OFX fica bem abaixo disso. */
export const MAX_IMPORT_BYTES = 5 * 1024 * 1024
/** Linhas por importação. O banco confere o mesmo teto. */
export const MAX_IMPORT_ROWS = 5000

export interface PreparedImport {
  format: ImportFormat
  /**
   * Fatura de cartão só entra em conta cartão, e extrato só em conta comum
   * (ADR 0015). Na fatura, compra vem negativa e pagamento positivo.
   */
  statementKind: StatementKind
  /** Na ordem do arquivo. */
  rows: StatementRow[]
  skipped: SkippedRow[]
  period: { first: LocalDate; last: LocalDate }
  totals: PeriodSummary
  /** Se as linhas já estão com a compra negativa. 'unknown': depende da conta (fitImport). */
  purchases: PurchaseSign
}

export type PrepareResult = { ok: true; value: PreparedImport } | { ok: false; error: ImportError }

const flipped = (rows: readonly StatementRow[]): StatementRow[] =>
  rows.map((r) => ({ ...r, amountCents: -r.amountCents }))

/** Linha de fatura que não é compra, pelo nome que os bancos dão. */
const NOT_A_PURCHASE =
  /^(inclusao de )?(pagamento|pagto|pgto)( de| da)?( fatura| recebido| efetuado| on ?line| antecipado|$)|\bestorno\b/

/**
 * Fatura que não diz o sinal da compra. Quem conta é o pagamento ou o estorno, que vai no
 * sentido contrário; sem nenhum, tudo de um sinal só é compra. Misturado e sem pista, a
 * maioria não basta (falha V3): `doubt` é a linha que a pessoa tem de dizer se é compra.
 */
function purchasesAsExpenses(rows: StatementRow[]): {
  rows: StatementRow[]
  doubt: StatementRow | null
} {
  const back = rows.filter((r) => NOT_A_PURCHASE.test(normalizeText(r.description)))
  const isBackPositive = back.map((r) => r.amountCents > 0)
  if (back.length > 0 && isBackPositive.every((p) => p === isBackPositive[0])) {
    return { rows: isBackPositive[0] === true ? rows : flipped(rows), doubt: null }
  }
  const positive = rows.filter((r) => r.amountCents > 0).length
  const guess = positive * 2 > rows.length ? flipped(rows) : rows
  const mixed = positive > 0 && positive < rows.length
  return { rows: guess, doubt: mixed ? (guess[0] ?? null) : null }
}

const summaryOf = (rows: readonly StatementRow[]) => summarize(rows.map((r) => r.amountCents))

export type ImportFit =
  | {
      ok: true
      prepared: PreparedImport
      onlyIncome: boolean
      /** Não dá para saber se compra vem positiva ou negativa: esta linha é uma compra? */
      ask: StatementRow | null
    }
  | { ok: false; needs: 'credit_card' | 'bank' }

/**
 * O arquivo na conta escolhida. O CSV que não diz se é extrato ou fatura segue a
 * conta: num cartão, compra é gasto (falha FF). `onlyIncome`: numa conta comum,
 * tudo positivo em várias linhas costuma ser fatura trazida para a conta errada.
 * `isPurchase`: o que a pessoa respondeu sobre a linha de `ask`.
 */
export function fitImport(
  prepared: PreparedImport,
  isCard: boolean,
  isPurchase: boolean | null = null,
): ImportFit {
  const { statementKind, format, rows, purchases } = prepared
  if (isCard && (statementKind === 'bank' || (format === 'csv' && purchases === 'unknown'))) {
    if (format !== 'csv') return { ok: false, needs: 'bank' }
    const read = purchases === 'unknown' ? purchasesAsExpenses(rows) : { rows, doubt: null }
    const isRight =
      read.doubt === null || isPurchase === null || isPurchase === read.doubt.amountCents < 0
    const fitted = isRight ? read.rows : flipped(read.rows)
    return {
      ok: true,
      prepared: {
        ...prepared,
        statementKind: 'credit_card',
        rows: fitted,
        totals: summaryOf(fitted),
      },
      onlyIncome: false,
      ask: read.doubt,
    }
  }
  if (!isCard && statementKind === 'credit_card') return { ok: false, needs: 'credit_card' }
  return {
    ok: true,
    prepared,
    onlyIncome:
      !isCard && format === 'csv' && rows.length > 2 && rows.every((r) => r.amountCents > 0),
    ask: null,
  }
}

export function prepareImport(bytes: Uint8Array, platform: ImportPlatform): PrepareResult {
  if (bytes.length === 0) return { ok: false, error: 'empty_file' }
  if (bytes.length > MAX_IMPORT_BYTES) return { ok: false, error: 'file_too_large' }

  const text = stripBom(platform.decode(bytes, detectCharset(bytes)))
  if (text.trim() === '') return { ok: false, error: 'empty_file' }

  let format: ImportFormat
  let statementKind: StatementKind
  let rows: StatementRow[]
  let skipped: SkippedRow[]
  let purchases: PurchaseSign = 'negative'
  if (looksLikeOfx(text)) {
    const ofx = parseOfx(text)
    ;({ rows, skipped } = ofx)
    statementKind = ofx.kind
    format = 'ofx'
  } else {
    const csv = parseCsv(text)
    if (csv === null) return { ok: false, error: 'unknown_format' }
    ;({ rows, skipped, format } = csv)
    statementKind = csv.kind
    purchases = csv.purchases
    if (purchases === 'positive') {
      rows = flipped(rows)
      purchases = 'negative'
    }
    // O resumo já sai no sentido mais provável; quem decide é o fitImport.
    if (statementKind === 'credit_card' && purchases === 'unknown') {
      rows = purchasesAsExpenses(rows).rows
    }
  }

  if (rows.length === 0) return { ok: false, error: 'no_transactions' }
  if (rows.length > MAX_IMPORT_ROWS) return { ok: false, error: 'too_many_rows' }

  const dates = rows.map((r) => r.occurredOn).sort()
  return {
    ok: true,
    value: {
      format,
      statementKind,
      rows,
      skipped,
      period: { first: dates[0] ?? '', last: dates.at(-1) ?? '' },
      totals: summaryOf(rows),
      purchases,
    },
  }
}
