/**
 * O que a fatura automática do Inter não resolveu sozinha (ADR 0051): linhas que
 * parecem repetidas ou que ela não sabe o que são. Não viram lançamento, nem
 * somam, até a pessoa responder.
 */
import { formatBRL, formatNumericDay } from '../lib/format.ts'
import type { LedgerGateway } from '../ledger/data/ledgerGateway.ts'
import { ok, type LedgerResult } from '../ledger/domain/errors.ts'

export interface InvoiceLine {
  msg: string
  order: number
  description: string
  /** Com sinal: compra negativa. */
  amountCents: number
  occurredOn: string | null
  /** O motivo como o banco guardou. */
  reason: string
  installment: { number: number; count: number } | null
  /** O lançamento da pessoa que parece ser esta linha. */
  twin: { id: string; description: string; occurredOn: string; amountCents: number } | null
}

export interface UnreadInvoice {
  msg: string
  /** Vencimento como veio na fatura, "05/01/2027". */
  due: string | null
  /** Diferença entre o total da fatura e o que foi lido dela. */
  missingCents: number
}

export interface InvoiceLeftovers {
  lines: InvoiceLine[]
  unread: UnreadInvoice[]
}

/** same = é o que já lancei; post = lança; skip = deixa de fora. */
export type InvoiceAnswer = 'same' | 'post' | 'skip'

export const NO_LEFTOVERS: InvoiceLeftovers = { lines: [], unread: [] }

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
const listOf = (value: unknown): Record<string, unknown>[] =>
  Array.isArray(value) ? value.filter(isRecord) : []
const text = (value: unknown): string => (typeof value === 'string' ? value : '')
const textOrNull = (value: unknown): string | null => (typeof value === 'string' ? value : null)
const int = (value: unknown): number => (Number.isSafeInteger(value) ? (value as number) : 0)

/** A resposta do banco, conferida campo a campo; o que não reconhece fica de fora. */
export function toLeftovers(data: unknown): InvoiceLeftovers {
  if (!isRecord(data)) return NO_LEFTOVERS
  return {
    lines: listOf(data.lines).map((l) => {
      const twin = isRecord(l.twin) ? l.twin : null
      const count = int(l.installmentCount)
      return {
        msg: text(l.msg),
        order: int(l.order),
        description: text(l.description),
        amountCents: int(l.cents),
        occurredOn: textOrNull(l.occurredOn),
        reason: text(l.reason),
        installment: count > 0 ? { number: int(l.installmentNumber), count } : null,
        twin:
          twin === null
            ? null
            : {
                id: text(twin.id),
                description: text(twin.description),
                occurredOn: text(twin.occurredOn),
                amountCents: int(twin.cents),
              },
      }
    }),
    unread: listOf(data.unread).map((u) => ({
      msg: text(u.msg),
      due: textOrNull(u.due),
      missingCents: int(u.missingCents),
    })),
  }
}

const REASONS: Record<string, string> = {
  'linha sem data': 'Veio sem data na fatura.',
  'pagamento de fatura sem o lado da conta no app':
    'É o pagamento de uma fatura, mas a saída da conta do banco não está no app.',
  'Pix no crédito que ainda não está no app': 'É um Pix no crédito que ainda não está no app.',
  'parcelamento de fatura ou acordo': 'É um parcelamento de fatura ou acordo.',
  'parece com um que você já lançou':
    'O lançamento que parecia ser ela é de outra compra ou não está mais aqui. Lance se ainda falta.',
  'igual a uma compra de outra fatura':
    'Uma compra igual, do mesmo dia, veio em outra fatura. Se foram duas, lance esta também.',
}

/** Por que a linha está aqui, em uma ou duas frases. */
export function leftoverText(line: InvoiceLine): string {
  if (line.twin === null) return REASONS[line.reason] ?? 'O app não soube o que é esta linha.'
  return `Parece “${line.twin.description}”, de ${formatNumericDay(line.twin.occurredOn)}, que você já tinha lançado. É a mesma compra?`
}

export const leftoverTitle = (line: InvoiceLine): string =>
  line.installment === null
    ? line.description
    : `${line.description} (parcela ${String(line.installment.number)} de ${String(line.installment.count)})`

export function unreadText({ due, missingCents }: UnreadInvoice): string {
  const invoice = due === null ? 'Numa fatura do Inter' : `Na fatura do Inter que vence ${due}`
  return `${invoice}, faltam ${formatBRL(missingCents)} entre o total e o que consegui ler. Compare com o PDF do banco e lance o que faltar.`
}

const ANSWERED: Record<InvoiceAnswer, string> = {
  same: 'Ficou um lançamento só.',
  post: 'Entrou nos lançamentos.',
  skip: 'Ficou de fora.',
}

/** "É outra" recusa o lançamento mostrado: se houver mais um parecido, o app pergunta dele. */
export const answeredText = (line: InvoiceLine, answer: InvoiceAnswer): string =>
  answer === 'post' && line.twin !== null ? 'Certo, é outra compra.' : ANSWERED[answer]

/** Tudo que espera a pessoa em Conferir. Sem as linhas da fatura, conta o resto. */
export async function countToReview(
  gateway: Pick<LedgerGateway, 'countPendingReview' | 'getInvoiceLeftovers'>,
): Promise<LedgerResult<number>> {
  const [pending, left] = await Promise.all([
    gateway.countPendingReview(),
    gateway.getInvoiceLeftovers(),
  ])
  if (!pending.ok || !left.ok) return pending
  return ok(pending.value + left.value.lines.length + left.value.unread.length)
}
