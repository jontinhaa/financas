/**
 * Formatação do bot. O bot é uma camada de interface, como o app: é aqui (e
 * só aqui) que centavos viram "R$ 12,34" (regra 1 do AGENTS.md). Mesmo jeito
 * do packages/app-data/src/lib/format.ts, que as funções não podem importar.
 */
import { assertCents, type Cents } from '../../../packages/core/src/money.ts'
import { addDays, type LocalDate } from '../../../packages/core/src/time.ts'

const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })

/** "R$ 1.234,56"; negativo com o sinal de menos tipográfico (U+2212). */
export function money(value: Cents): string {
  assertCents(value)
  // Intl separa "R$" do número com espaço fixo; no chat, espaço comum quebra melhor.
  const absolute = brl.format(Math.abs(value) / 100).replace(/\s/u, ' ')
  return value < 0 ? `−${absolute}` : absolute
}

/** Resultado com sinal explícito: "+R$ 10,00" ou "−R$ 10,00". */
export function signedMoney(value: Cents): string {
  return value > 0 ? `+${money(value)}` : money(value)
}

/** "hoje", "ontem" ou "05/12" (com o ano, se não for o deste ano). */
export function dayLabel(date: LocalDate, today: LocalDate): string {
  if (date === today) return 'hoje'
  if (date === addDays(today, -1)) return 'ontem'
  const dayMonth = `${date.slice(8, 10)}/${date.slice(5, 7)}`
  return date.slice(0, 4) === today.slice(0, 4) ? dayMonth : `${dayMonth}/${date.slice(0, 4)}`
}

/** "a", "a e b", "a, b e c". */
export function joinList(items: readonly string[]): string {
  if (items.length <= 1) return items.join('')
  return `${items.slice(0, -1).join(', ')} e ${items.at(-1) ?? ''}`
}
