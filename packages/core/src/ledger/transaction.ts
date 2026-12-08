/**
 * Lançamentos: sinal do valor, limites de entrada e saldos.
 *
 * Convenção (migration de lançamentos): negativo = saída, positivo = entrada,
 * nunca zero. Os limites aqui são os mesmos dos `check` do banco; o banco
 * confere de novo, isto aqui dá a mensagem certa antes de a requisição sair.
 * Sem Zod aqui: este módulo entra na carga inicial do app (saldos). Os
 * schemas ficam em transactionSchema.ts.
 */
import { assertCents, sumCents, type Cents } from '../money.ts'
import type { TransactionKind } from './kinds.ts'

/** Teto de R$ 1 bilhão por lançamento e por saldo inicial (igual ao banco). */
export const MAX_AMOUNT_CENTS = 100_000_000_000
/** Data mais antiga aceita para um lançamento (igual ao banco). */
export const MIN_TRANSACTION_DATE = '2000-01-01'
export const DESCRIPTION_MAX_LENGTH = 200
export const ACCOUNT_NAME_MAX_LENGTH = 60
export const CATEGORY_NAME_MAX_LENGTH = 40
/** Tags: nome curto e no máximo 10 por lançamento (iguais ao banco). */
export const TAG_NAME_MAX_LENGTH = 30
export const MAX_TAGS_PER_TRANSACTION = 10

/**
 * Valor com sinal a partir do tipo e do valor digitado (sempre positivo):
 * gasto de R$ 32 vira -3200, receita de R$ 32 vira 3200.
 */
export function signedAmount(kind: TransactionKind, absoluteCents: Cents): Cents {
  assertCents(absoluteCents)
  if (absoluteCents <= 0 || absoluteCents > MAX_AMOUNT_CENTS) {
    throw new RangeError(`valor fora da faixa: ${String(absoluteCents)}`)
  }
  return kind === 'expense' ? -absoluteCents : absoluteCents
}

/** Tipo de um valor já gravado: negativo é gasto. */
export function kindOfAmount(amountCents: Cents): TransactionKind {
  assertCents(amountCents)
  if (amountCents === 0) throw new RangeError('lançamento não tem valor zero')
  return amountCents < 0 ? 'expense' : 'income'
}

/** Saldo de cada conta: saldo inicial + todos os lançamentos dela. */
export function balancesByAccount(
  accounts: readonly { id: string; openingBalanceCents: Cents }[],
  transactions: readonly { accountId: string; amountCents: Cents }[],
): Map<string, Cents> {
  const amounts = new Map<string, Cents[]>()
  for (const account of accounts) amounts.set(account.id, [account.openingBalanceCents])
  for (const t of transactions) amounts.get(t.accountId)?.push(t.amountCents)
  return new Map([...amounts].map(([id, values]) => [id, sumCents(values)]))
}

export interface PeriodSummary {
  /** Soma das entradas (positiva ou zero). */
  incomeCents: Cents
  /** Soma das saídas, em valor absoluto (positiva ou zero). */
  expenseCents: Cents
  /** Entradas menos saídas, com sinal. */
  netCents: Cents
}

/** Entradas, saídas e resultado de uma lista de valores com sinal. */
export function summarize(amounts: readonly Cents[]): PeriodSummary {
  const income = sumCents(amounts.filter((v) => v > 0))
  const expense = sumCents(amounts.filter((v) => v < 0))
  // `-0` vira 0: sem isso, um mês sem gastos mostraria "-R$ 0,00".
  return {
    incomeCents: income,
    expenseCents: expense === 0 ? 0 : -expense,
    netCents: sumCents([income, expense]),
  }
}

/**
 * Entradas e saídas de uma lista de lançamentos, sem as transferências
 * (ADR 0015): pagar a fatura ou passar dinheiro entre contas não é gasto nem
 * receita, só muda o dinheiro de lugar.
 */
export function summarizeLedger(
  rows: readonly { amountCents: Cents; transferId: string | null }[],
): PeriodSummary {
  return summarize(rows.filter((r) => r.transferId === null).map((r) => r.amountCents))
}
