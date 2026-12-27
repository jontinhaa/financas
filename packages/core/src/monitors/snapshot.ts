/**
 * O retrato de uma pessoa que o banco devolve para os vigias
 * (public.monitor_snapshot). O servidor confere com este schema antes de
 * calcular: dado fora do formato para a rodada dessa pessoa, em vez de virar
 * aviso errado.
 */
import { z } from 'zod'

import { TRANSACTION_KINDS } from '../ledger/kinds.ts'
import { isYearMonth } from '../ledger/month.ts'
import { isCents } from '../money.ts'
import { CADENCES } from '../recurring/series.ts'
import { SERIES_STATUSES } from '../recurring/status.ts'
import { isLocalDate } from '../time.ts'
import { BUILTIN_MONITOR_KEYS, type LocalClock, type MonitorInput } from './types.ts'

const cents = z.number().refine(isCents, 'precisa ser um inteiro em centavos')
const localDate = z.string().refine(isLocalDate, 'data inválida')

export const monitorSnapshotSchema = z.strictObject({
  firstActivity: localDate.nullable(),
  categories: z.array(
    z.strictObject({
      id: z.uuid(),
      kind: z.enum(TRANSACTION_KINDS),
      parentId: z.uuid().nullable(),
    }),
  ),
  transactions: z.array(
    z.strictObject({
      id: z.uuid(),
      accountId: z.uuid(),
      categoryId: z.uuid().nullable(),
      amountCents: cents,
      occurredOn: localDate,
      transferId: z.uuid().nullable(),
      // z.guid, não z.uuid: a fatura automática do Inter monta o grupo com md5(...)::uuid,
      // que não tem versão RFC, e um só desses derrubava a rodada inteira da pessoa.
      installmentGroupId: z.guid().nullable(),
      // O banco limita 200 caracteres; aqui conta UTF-16 (emoji vale 2), daí a folga.
      description: z.string().max(800),
    }),
  ),
  budgets: z.array(
    z.strictObject({
      categoryId: z.uuid(),
      month: z.string().refine(isYearMonth, 'mês inválido'),
      plannedCents: cents,
    }),
  ),
  reimbursements: z.array(
    z.strictObject({
      expenseTransactionId: z.uuid(),
      amountCents: cents,
      settledTransactionId: z.uuid().nullable(),
    }),
  ),
  rules: z.array(
    z.strictObject({
      id: z.uuid(),
      monitorKey: z.enum(BUILTIN_MONITOR_KEYS),
      dayOfMonth: z.number().int().min(1).max(28).nullable(),
      localTime: z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/),
    }),
  ),
  // Com default: a função nova continua lendo o retrato do banco antigo,
  // então ela pode subir antes da migration (ADR 0026).
  wishes: z
    .array(z.strictObject({ id: z.uuid(), amountCents: cents, remindOn: localDate }))
    .default([]),
  // Contas que voltam (ADR 0027), também com default pela mesma razão.
  cardAccountIds: z.array(z.uuid()).default([]),
  recurringSeries: z
    .array(
      z.strictObject({
        id: z.uuid(),
        seriesKey: z.string().regex(/^[0-9a-f]{64}$/),
        cadence: z.enum(CADENCES),
        status: z.enum(SERIES_STATUSES),
        anchorOn: localDate.nullable(),
        amountCents: cents.nullable(),
        transactionId: z.uuid().nullable(),
      }),
    )
    .default([]),
  // Regras próprias (foco do mês, ADR 0028). O filtro é conferido no vigia,
  // regra por regra: um filtro ruim não derruba a rodada.
  customRules: z.array(z.strictObject({ id: z.uuid(), filter: z.unknown() })).default([]),
})

export type MonitorSnapshot = z.infer<typeof monitorSnapshotSchema>

/** Valida o retrato e junta com a hora da rodada. Lança se o formato não bater. */
export function toMonitorInput(raw: unknown, now: LocalClock): MonitorInput {
  return { now, ...monitorSnapshotSchema.parse(raw) }
}
