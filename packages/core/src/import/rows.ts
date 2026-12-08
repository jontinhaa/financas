/**
 * Validação comum de uma linha de extrato, venha do OFX ou do CSV. Os limites
 * são os mesmos dos `check` do banco (ADR 0012): o banco confere de novo.
 */
import type { Cents } from '../money.ts'
import {
  DESCRIPTION_MAX_LENGTH,
  MAX_AMOUNT_CENTS,
  MIN_TRANSACTION_DATE,
} from '../ledger/transaction.ts'
import { isLocalDate } from '../time.ts'
import type { SkippedRow, StatementRow } from './types.ts'

export const EMPTY_DESCRIPTION = 'Lançamento sem descrição'

/** Espaços em sequência viram um só; corta no limite do banco. */
export function cleanDescription(text: string): string {
  const clean = text.replace(/\s+/g, ' ').trim()
  if (clean === '') return EMPTY_DESCRIPTION
  if (clean.length <= DESCRIPTION_MAX_LENGTH) return clean
  // O banco conta caracteres (char_length); cortar em unidades UTF-16 dá no
  // máximo 200 caracteres. Só não pode partir um emoji ao meio.
  const last = clean.charCodeAt(DESCRIPTION_MAX_LENGTH - 1)
  const end = last >= 0xd800 && last <= 0xdbff ? DESCRIPTION_MAX_LENGTH - 1 : DESCRIPTION_MAX_LENGTH
  return clean.slice(0, end).trim()
}

export function toStatementRow(
  line: number,
  occurredOn: string | null,
  amountCents: Cents | null,
  description: string,
): StatementRow | SkippedRow {
  if (occurredOn === null || !isLocalDate(occurredOn)) return { line, reason: 'invalid_date' }
  if (occurredOn < MIN_TRANSACTION_DATE) return { line, reason: 'date_too_old' }
  if (amountCents === null) return { line, reason: 'invalid_amount' }
  if (amountCents === 0) return { line, reason: 'zero_amount' }
  if (Math.abs(amountCents) > MAX_AMOUNT_CENTS) return { line, reason: 'amount_too_large' }
  return { occurredOn, amountCents, description: cleanDescription(description) }
}

export function isSkipped(row: StatementRow | SkippedRow): row is SkippedRow {
  return 'reason' in row
}
