import { assertCents, type Cents } from '@financas/core'

const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })

/**
 * Formata centavos como "R$ 1.234,56". É o único ponto em que o valor vira
 * fração, e só para exibir (regra 1 do AGENTS.md).
 */
export function formatBRL(value: Cents): string {
  assertCents(value)
  return brl.format(value / 100)
}
