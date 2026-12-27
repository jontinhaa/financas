/**
 * Textos da importação, em pt-BR e no tom do app: curtos, com o número e o
 * próximo passo.
 */
import type {
  ImportError,
  ImportFormat,
  SkippedRow,
  SkipReason,
  StatementRow,
} from '@financas/core'

import { formatBRL } from '../../lib/format.ts'

/** O arquivo não é da conta escolhida: fatura num cartão, extrato numa conta comum. */
export const FIT_TEXT = {
  credit_card: 'Esse arquivo é fatura de cartão. Escolha o cartão dessa fatura.',
  bank: 'Esse arquivo é extrato de conta, não fatura. Escolha a conta do banco, ou exporte a fatura em OFX ou CSV.',
} as const

export const ONLY_INCOME_TEXT =
  'Todos os valores desse arquivo vão entrar como dinheiro recebido. Se for uma fatura, escolha o cartão dela.'

/** O arquivo mistura valores com e sem sinal e não diz qual é a compra: a pessoa olha uma linha. */
export const askPurchaseText = (row: StatementRow): string =>
  `Este arquivo não diz o que é compra e o que é pagamento. “${row.description}”, de ${formatBRL(Math.abs(row.amountCents))}, é uma compra?`

export const FORMAT_LABELS: Record<ImportFormat, string> = {
  ofx: 'OFX',
  csv_inter: 'CSV do Inter',
  csv_itau: 'CSV do Itaú',
  csv: 'CSV',
}

export const IMPORT_ERROR_MESSAGES: Record<ImportError, string> = {
  empty_file: 'O arquivo está vazio. Exporte o extrato de novo e tente outra vez.',
  file_too_large: 'O arquivo passa de 5 MB. Exporte um período menor, um mês por exemplo.',
  unknown_format:
    'Não reconheci esse arquivo. Use o OFX ou o CSV do extrato da conta (Itaú ou Inter).',
  no_transactions: 'Não achei nenhum lançamento nesse arquivo. Confira o período exportado.',
  too_many_rows: 'São mais de 5.000 lançamentos num arquivo só. Exporte um período menor.',
}

const SKIP_LABELS: Record<SkipReason, string> = {
  balance_line: 'de saldo',
  invalid_date: 'com data inválida',
  date_too_old: 'com data antes de 2000',
  invalid_amount: 'com valor ilegível',
  zero_amount: 'com valor zero',
  amount_too_large: 'com valor acima do limite',
}

/** "1 lançamento" / "3 lançamentos". */
export function plural(count: number, one: string, many: string): string {
  return `${count.toLocaleString('pt-BR')} ${count === 1 ? one : many}`
}

/**
 * Resumo do que ficou de fora: "3 linhas ficaram de fora: 2 de saldo e 1 com
 * data inválida (linha 8)". Linha de saldo não ganha número: é esperada.
 */
export function describeSkipped(skipped: readonly SkippedRow[]): string | null {
  if (skipped.length === 0) return null
  const byReason = new Map<SkipReason, number[]>()
  for (const s of skipped) byReason.set(s.reason, [...(byReason.get(s.reason) ?? []), s.line])

  const parts = [...byReason].map(([reason, lines]) => {
    const label = `${lines.length.toLocaleString('pt-BR')} ${SKIP_LABELS[reason]}`
    if (reason === 'balance_line') return label
    const shown = lines.slice(0, 5).join(', ')
    const more = lines.length > 5 ? '…' : ''
    return `${label} (${lines.length === 1 ? 'linha' : 'linhas'} ${shown}${more})`
  })
  const list =
    parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(', ')} e ${parts.at(-1) ?? ''}`
  const head =
    skipped.length === 1
      ? '1 linha ficou de fora'
      : `${plural(skipped.length, 'linha', 'linhas')} ficaram de fora`
  return `${head}: ${list ?? ''}.`
}
