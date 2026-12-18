/**
 * O gabarito da lupa no CI (ADR 0037). Quebra se a busca piorar.
 */
import { describe, expect, it } from 'vitest'

import { CATALOG, catalogEntry } from '../catalog.ts'
import { LENS_CANDIDATES, lensCandidates, localLensAnswer } from './answer.ts'
import { GOLDEN } from './golden.ts'
import { normalizeLensText } from './normalize.ts'

const positives = GOLDEN.filter((c) => c.kind === 'positive')
const negatives = GOLDEN.filter((c) => c.kind === 'negative')
const excluded = GOLDEN.filter((c) => c.kind === 'excluded')

describe('gabarito da lupa', () => {
  it('tem o tamanho combinado e a pergunta do pedido', () => {
    expect(GOLDEN.length).toBeGreaterThanOrEqual(80)
    expect(positives.length).toBeGreaterThanOrEqual(60)
    expect(negatives.length).toBeGreaterThanOrEqual(15)
    expect(excluded.length).toBeGreaterThanOrEqual(5)
    expect(GOLDEN.map((c) => c.question)).toContain(
      'qual o gráfico que dá pra eu ver qual foi o meu dia mais gastão?',
    )
  })

  it('só aceita ids que existem, e o excluído é mesmo excluído', () => {
    for (const c of GOLDEN)
      for (const id of c.accept) expect(catalogEntry(id), `${c.question} → ${id}`).toBeDefined()
    for (const c of excluded)
      expect(c.accept.every((id) => catalogEntry(id)?.status === 'excluded')).toBe(true)
  })

  it('não decora o catálogo: nenhuma pergunta é igual a um exemplo', () => {
    const examples = new Set(CATALOG.flatMap((e) => e.examples.map(normalizeLensText)))
    for (const c of GOLDEN)
      expect(examples.has(normalizeLensText(c.question)), c.question).toBe(false)
  })

  it('a tela certa está entre as 12 candidatas em 100% das positivas e excluídas', () => {
    const misses = [...positives, ...excluded].filter((c) => {
      const ids = lensCandidates(c.question, CATALOG).map((e) => e.id)
      return !c.accept.some((id) => ids.includes(id))
    })
    expect(LENS_CANDIDATES).toBe(12)
    expect(misses.map((c) => c.question)).toEqual([])
  })

  it('o top-3 local acerta em pelo menos 85% das positivas', () => {
    const hits = positives.filter((c) => {
      const answer = localLensAnswer(c.question, CATALOG)
      const top3 = [answer.match, ...answer.alternatives].filter((id) => id !== null).slice(0, 3)
      return c.accept.some((id) => top3.includes(id))
    })
    expect(hits.length / positives.length).toBeGreaterThanOrEqual(0.85)
  })

  it('nenhuma negativa vira "exato" no modo local', () => {
    for (const c of negatives)
      expect(localLensAnswer(c.question, CATALOG).coverage, c.question).not.toBe('exact')
  })

  it('as excluídas caem no item excluído, com o motivo do catálogo', () => {
    for (const c of excluded) {
      const answer = localLensAnswer(c.question, CATALOG)
      expect(answer.excluded, c.question).toBe('horario-do-dia')
      expect(catalogEntry('horario-do-dia')?.excludedReason).toBeTruthy()
    }
  })
})
