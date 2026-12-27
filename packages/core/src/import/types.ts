/**
 * Tipos da importação de extrato (ADR 0014).
 *
 * O arquivo é lido no aparelho: o core recebe os bytes e devolve só as linhas
 * (data, valor, descrição). Nada do arquivo bruto vai para o banco.
 */
import type { Cents } from '../money.ts'
import type { LocalDate } from '../time.ts'

/** Formatos reconhecidos. `csv` é um CSV com cabeçalho de data, descrição e valor. */
export const IMPORT_FORMATS = ['ofx', 'csv_inter', 'csv_itau', 'csv'] as const
export type ImportFormat = (typeof IMPORT_FORMATS)[number]

export type Charset = 'utf-8' | 'windows-1252'

/** Extrato de conta ou fatura de cartão. O OFX diz qual é; no CSV, o cabeçalho às vezes diz. */
export type StatementKind = 'bank' | 'credit_card'

/**
 * O que o core precisa da plataforma e não existe no ES puro. O navegador e o
 * Deno passam `TextDecoder` e `crypto.subtle`.
 */
export interface ImportPlatform {
  decode: (bytes: Uint8Array, charset: Charset) => string
}

/** Uma linha do extrato, já lida e validada. */
export interface StatementRow {
  occurredOn: LocalDate
  /** Com sinal: negativo = saída. Nunca zero. */
  amountCents: Cents
  /** Já sem espaços sobrando e cortada no limite do banco. */
  description: string
}

export type SkipReason =
  | 'invalid_date'
  | 'date_too_old'
  | 'invalid_amount'
  | 'zero_amount'
  | 'amount_too_large'
  | 'balance_line'

/** Linha do arquivo que não virou lançamento, com o número dela (a partir de 1). */
export interface SkippedRow {
  line: number
  reason: SkipReason
}

export type ImportError =
  'empty_file' | 'file_too_large' | 'unknown_format' | 'no_transactions' | 'too_many_rows'
