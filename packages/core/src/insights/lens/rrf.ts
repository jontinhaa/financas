/**
 * Reciprocal Rank Fusion (Cormack, Clarke e Büttcher, 2009), igual ao do JusBot
 * (backend/src/rag/retrieval.py): cada lista dá 1 / (k + posição) a cada item,
 * com a posição começando em 1, e a soma ordena. k = 60 é o valor do artigo.
 *
 * Só a posição conta, nunca o score de cada lista, porque scores de buscas
 * diferentes não se comparam (achado do JusBot sobre score como corte).
 */
export const RRF_K = 60

export function rrf(lists: readonly (readonly string[])[], k = RRF_K): string[] {
  const scores = new Map<string, number>()
  const firstSeen = new Map<string, number>()
  let order = 0
  for (const list of lists) {
    const seen = new Set<string>()
    list.forEach((id, index) => {
      if (seen.has(id)) return
      seen.add(id)
      scores.set(id, (scores.get(id) ?? 0) + 1 / (k + index + 1))
      if (!firstSeen.has(id)) firstSeen.set(id, order++)
    })
  }
  return [...scores.keys()].sort(
    (a, b) =>
      (scores.get(b) ?? 0) - (scores.get(a) ?? 0) ||
      (firstSeen.get(a) ?? 0) - (firstSeen.get(b) ?? 0),
  )
}
