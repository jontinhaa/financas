/**
 * "Abre o orçamento", "qual gráfico mostra o dia que mais gasto?": o Financin
 * leva à tela, com a busca local da lupa (ADR 0037 e 0048). Só age quando a
 * pessoa pede um lugar; pergunta de número segue para quem responde número.
 */
import { CATALOG, catalogEntry, localLensAnswer, normalizeText } from '@financas/core'

import type { PlanReply } from './askPlans.ts'

/** Pede um lugar: a melhor da busca serve. */
const WANTS_PLACE =
  /^(abr(e|ir|a)|me leva|vai pr?a|ir pr?a|cade|onde (eu )?(vejo|acho|fica|encontro|ta|esta))\b|\b(qual|que|em qual|em que) (o |a )?(grafico|tela|painel|aba)\b/
/** Pode ser um lugar ou um número: só vale se for exatamente uma tela. */
const MAYBE_PLACE = /^(mostra|mostrar|me mostra|ver|quero ver)\b/
/** Telas sem número para responder: o nome já é o pedido. */
const BY_NAME = new Set(['fechamento', 'retrospectiva'])

export function askScreen(text: string): PlanReply | null {
  const plain = normalizeText(text)
  const answer = localLensAnswer(text, CATALOG)
  if (answer.match === null) return null
  const exact = answer.coverage === 'exact'
  const wants =
    WANTS_PLACE.test(plain) || (exact && (MAYBE_PLACE.test(plain) || BY_NAME.has(answer.match)))
  if (!wants) return null
  const found = [answer.match, ...(exact ? [] : answer.alternatives.slice(0, 1))].flatMap(
    (id) => catalogEntry(id) ?? [],
  )
  const [first] = found
  if (first === undefined) return null
  return {
    kind: 'plan',
    text: `${first.title}: ${first.summary.charAt(0).toLocaleLowerCase('pt-BR')}${first.summary.slice(1)}`,
    links: found.map((entry) => ({ to: 'screen', id: entry.id, label: `Abrir ${entry.title}` })),
    planId: null,
  }
}
