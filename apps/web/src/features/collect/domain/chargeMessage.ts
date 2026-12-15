/**
 * A mensagem de cobrança (ADR 0028). Fica só no aparelho: a pessoa edita na
 * prévia e manda pelo compartilhar. O código vai numa linha à parte, para dar
 * para copiar só ele.
 */
import { buildPixCopyPaste, pixKeyTypeOf, type Cents, type LocalDate } from '@financas/core'

import { formatBRL } from '../../../lib/format.ts'
import type { PixProfile } from '../../ledger/domain/types.ts'

/** "2026-12-12" → "12/12". */
const dayMonth = (date: LocalDate) => `${date.slice(8, 10)}/${date.slice(5, 7)}`

export function chargeMessage(input: {
  debtorName: string
  description: string | null
  occurredOn: LocalDate | null
  amountCents: Cents
}): string {
  const amount = formatBRL(input.amountCents)
  const what =
    input.description === null || input.occurredOn === null
      ? `Ficou ${amount} pra você.`
      : `Sobre ${input.description.trim()} de ${dayMonth(input.occurredOn)}: ficou ${amount} pra você.`
  return `Oi, ${input.debtorName.trim()}! ${what} Quando der, é só usar o Pix copia e cola aqui embaixo. Valeu!`
}

/** O Pix copia-e-cola com o valor; null se a chave guardada não fecha mais. */
export function chargeCode(profile: PixProfile, amountCents: Cents): string | null {
  const type = pixKeyTypeOf(profile.key)
  if (type === null) return null
  try {
    return buildPixCopyPaste({
      key: { type, value: profile.key },
      name: profile.name,
      city: profile.city,
      amountCents,
    })
  } catch {
    return null
  }
}
