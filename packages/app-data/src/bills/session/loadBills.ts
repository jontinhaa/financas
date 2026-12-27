/**
 * Contas a pagar no app (ADR 0048): junta as contas cadastradas, o que a
 * pessoa marcou e as cobranças que chegaram, e o core diz em que pé está cada
 * vencimento.
 */
import {
  addDays,
  BILL_LATE_DAYS,
  BILL_MATCH_DAYS,
  billDues,
  guessBillSeries,
  openBills,
  seriesKeyOf,
  type Bill,
  type BillCharge,
  type BillDue,
  type LocalDate,
} from '@financas/core'

import type { LedgerGateway } from '../../ledger/data/ledgerGateway.ts'
import { ok, type LedgerResult } from '../../ledger/domain/errors.ts'
import type { Transaction } from '../../ledger/domain/types.ts'

/** Meses de cobrança lidos antes do período: a conta que varia usa as últimas três. */
const HISTORY_DAYS = 120

export interface BillsData {
  available: boolean
  bills: Bill[]
  dues: BillDue[]
  /** "É esta a conta?": cobranças de outro nome que só a pessoa sabe se são uma conta daqui. */
  questions: BillQuestion[]
}

export interface BillQuestion {
  bill: Bill
  charge: BillCharge
  /** O nome como veio no lançamento. */
  label: string
  /** Hash da série, para ligar ou recusar. */
  hash: string
}

// O hash é sempre o mesmo para a mesma chave e pessoa: cada chave é calculada uma vez.
const hashes = new WeakMap<LedgerGateway, Map<string, string>>()

export async function hashedKey(
  gateway: LedgerGateway,
  description: string,
): Promise<LedgerResult<string | null>> {
  const key = seriesKeyOf(description)
  return key === null ? ok(null) : hashOfSeries(gateway, key)
}

export async function hashOfSeries(
  gateway: LedgerGateway,
  key: string,
): Promise<LedgerResult<string>> {
  let known = hashes.get(gateway)
  if (known === undefined) {
    known = new Map()
    hashes.set(gateway, known)
  }
  const found = known.get(key)
  if (found !== undefined) return ok(found)
  const hash = await gateway.hashSeriesKey(key)
  if (hash.ok) known.set(key, hash.value)
  return hash
}

const NOT_KNOWN = 'sem-hash:'

/**
 * O hash para comparar, que nunca falha. Ele pede a sessão, e sem internet a sessão
 * vence em uma hora: um nome novo não pode derrubar a tela inteira (falha Z1 do QA). Sem
 * o hash, a chave marcada só é igual a ela mesma, que é o certo: decisão guardada sobre
 * esse nome já teria deixado o hash na cópia do aparelho. Não serve para gravar.
 */
export async function hashToCompare(gateway: LedgerGateway, key: string): Promise<string> {
  const hash = await hashOfSeries(gateway, key)
  return hash.ok ? hash.value : `${NOT_KNOWN}${key}`
}

/** Só o hash de verdade pode ser gravado. */
export const isRealHash = (hash: string): boolean => !hash.startsWith(NOT_KNOWN)

const nameHash = async (gateway: LedgerGateway, description: string) => {
  const key = seriesKeyOf(description)
  return key === null ? null : hashToCompare(gateway, key)
}

/**
 * As séries do extrato que já são uma conta cadastrada: pela ligação ou pelo nome,
 * que é o do lançamento quando a pessoa marca "paguei" sem extrato.
 */
export async function billSeriesHashes(
  gateway: LedgerGateway,
  bills: readonly Bill[],
): Promise<Set<string>> {
  const hashes = new Set<string>()
  for (const bill of bills) {
    if (bill.cadence === 'once') continue
    const hash = bill.seriesKey ?? (await nameHash(gateway, bill.name))
    if (hash !== null) hashes.add(hash)
  }
  return hashes
}

const isSpending = (t: Transaction) => t.amountCents < 0 && t.transferId === null

export async function loadBills(
  gateway: LedgerGateway,
  { today, from, to }: { today: LocalDate; from: LocalDate; to: LocalDate },
): Promise<LedgerResult<BillsData>> {
  const book = await gateway.getBillBook()
  if (!book.ok) return book
  const { available, bills, payments } = book.value
  if (bills.length === 0) return ok({ available, bills: [], dues: [], questions: [] })

  const rows = await gateway.listTransactionsBetween(
    addDays(from, -HISTORY_DAYS),
    addDays(to, BILL_MATCH_DAYS + 1),
  )
  if (!rows.ok) return rows
  const linked = bills.some((b) => b.seriesKey !== null)
  const values = new Set(bills.map((b) => b.amountCents))
  const charges: BillCharge[] = []
  const labels = new Map<string, string>()
  for (const t of rows.value.filter(isSpending)) {
    labels.set(t.id, t.description)
    // O hash custa uma ida ao servidor por nome novo: só para quem pode ser uma conta.
    const seriesKey =
      linked || values.has(-t.amountCents) ? await nameHash(gateway, t.description) : null
    charges.push({
      id: t.id,
      occurredOn: t.occurredOn,
      amountCents: -t.amountCents,
      seriesKey,
      nameKey: seriesKeyOf(t.description),
      accountId: t.accountId,
    })
  }
  // Conta de valor que muda: o hash só do nome que virou pergunta, e não de cada compra
  // parecida. Com ele dá para ver se a pessoa já disse que são duas; aí, tenta a próxima.
  let guesses = guessBillSeries(bills, charges, payments)
  for (;;) {
    const unknown = [...guesses.values()].find((c) => c.seriesKey === null)
    if (unknown === undefined) break
    const seriesKey = await nameHash(gateway, labels.get(unknown.id) ?? '')
    if (seriesKey === null) break
    for (const c of charges) if (c.nameKey === unknown.nameKey) c.seriesKey = seriesKey
    guesses = guessBillSeries(bills, charges, payments)
  }
  return ok({
    available,
    bills,
    dues: billDues({ bills, payments, charges, today, from, to }),
    questions: [...guesses].flatMap(([id, charge]) => {
      const bill = bills.find((b) => b.id === id)
      // Sem o hash de verdade não dá para gravar a resposta: a pergunta espera a rede.
      return bill === undefined || charge.seriesKey === null || !isRealHash(charge.seriesKey)
        ? []
        : [{ bill, charge, label: labels.get(charge.id) ?? '', hash: charge.seriesKey }]
    }),
  })
}

/** O que ainda falta pagar até `until`, com as atrasadas recentes. */
export async function loadOpenBills(
  gateway: LedgerGateway,
  { today, until }: { today: LocalDate; until: LocalDate },
): Promise<LedgerResult<Pick<BillsData, 'bills'> & { open: BillDue[] }>> {
  const data = await loadBills(gateway, {
    today,
    from: addDays(today, -BILL_LATE_DAYS),
    to: until,
  })
  if (!data.ok) return data
  const { bills, dues } = data.value
  return ok({ bills, open: openBills(dues, today) })
}
