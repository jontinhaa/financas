/** O que o app guarda das contas a pagar (ADR 0048). */
import type { Bill, BillPayment } from '@financas/core'

export interface BillBook {
  /** false = o banco ainda não tem as tabelas: a tela mostra só o que o app achou sozinho. */
  available: boolean
  bills: Bill[]
  payments: BillPayment[]
}

export const EMPTY_BILL_BOOK: BillBook = { available: false, bills: [], payments: [] }
