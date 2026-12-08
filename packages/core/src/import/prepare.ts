/**
 * Do arquivo às linhas prontas para importar (ADR 0014). Roda no aparelho:
 * os bytes nunca saem dele, só as linhas lidas.
 */
import { summarize, type PeriodSummary } from '../ledger/transaction.ts'
import type { LocalDate } from '../time.ts'
import { detectCharset, stripBom } from './charset.ts'
import { parseCsv } from './csv.ts'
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
}

export type PrepareResult = { ok: true; value: PreparedImport } | { ok: false; error: ImportError }

export function prepareImport(bytes: Uint8Array, platform: ImportPlatform): PrepareResult {
  if (bytes.length === 0) return { ok: false, error: 'empty_file' }
  if (bytes.length > MAX_IMPORT_BYTES) return { ok: false, error: 'file_too_large' }

  const text = stripBom(platform.decode(bytes, detectCharset(bytes)))
  if (text.trim() === '') return { ok: false, error: 'empty_file' }

  let format: ImportFormat
  let statementKind: StatementKind = 'bank'
  let rows: StatementRow[]
  let skipped: SkippedRow[]
  if (looksLikeOfx(text)) {
    const ofx = parseOfx(text)
    ;({ rows, skipped } = ofx)
    statementKind = ofx.kind
    format = 'ofx'
  } else {
    const csv = parseCsv(text)
    if (csv === null) return { ok: false, error: 'unknown_format' }
    ;({ rows, skipped, format } = csv)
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
      totals: summarize(rows.map((r) => r.amountCents)),
    },
  }
}
