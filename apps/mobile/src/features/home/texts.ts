import { formatBRL } from '@financas/app-data/lib/format.ts'
import type { Cents } from '@financas/core'

/** A frase embaixo do número grande: a comparação com o normal, em palavras. */
export function paceSentence(diff: Cents | null, day: number | null): string {
  if (diff === null)
    return 'Com um mês inteiro de lançamentos, aqui aparece a comparação com a sua média.'
  const when = day === null ? 'até aqui' : `no dia ${String(day)}`
  if (diff === 0) return `Igual à sua média ${when}.`
  return `${formatBRL(Math.abs(diff))} ${diff < 0 ? 'abaixo' : 'acima'} da sua média ${when}.`
}
