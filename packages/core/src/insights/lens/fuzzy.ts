/**
 * Erro de digitação (ADR 0037): "fatrua", "cotnas", "calendairo". Uma palavra
 * que não existe no vocabulário da lupa é trocada pela conhecida mais perto:
 * a distância de edição (com troca de letras vizinhas) decide, e os trigramas
 * de letras desempatam.
 */

/** Trigramas de letras com bordas: "mes" → " me", "mes", "es ". */
export function trigrams(word: string): Set<string> {
  const padded = ` ${word} `
  const out = new Set<string>()
  for (let i = 0; i + 3 <= padded.length; i += 1) out.add(padded.slice(i, i + 3))
  return out
}

/** Semelhança de Jaccard entre os trigramas das duas palavras (0 a 1). */
export function trigramSimilarity(a: string, b: string): number {
  const ta = trigrams(a)
  const tb = trigrams(b)
  let shared = 0
  for (const t of ta) if (tb.has(t)) shared += 1
  const union = ta.size + tb.size - shared
  return union === 0 ? 0 : shared / union
}

/**
 * Distância de edição com troca de letras vizinhas (Damerau, versão OSA):
 * "fatrua" está a 1 de "fatura". Para cedo quando passa de `max`.
 */
export function editDistance(a: string, b: string, max = 2): number {
  if (Math.abs(a.length - b.length) > max) return max + 1
  const cols = b.length + 1
  // Matriz achatada: célula (i, j) fica em i * cols + j.
  const d = new Array<number>((a.length + 1) * cols).fill(0)
  const at = (i: number, j: number): number => d[i * cols + j] ?? 0
  for (let i = 0; i <= a.length; i += 1) d[i * cols] = i
  for (let j = 0; j < cols; j += 1) d[j] = j
  for (let i = 1; i <= a.length; i += 1) {
    let rowMin = Number.POSITIVE_INFINITY
    for (let j = 1; j < cols; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      let value = Math.min(at(i - 1, j) + 1, at(i, j - 1) + 1, at(i - 1, j - 1) + cost)
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        value = Math.min(value, at(i - 2, j - 2) + 1)
      }
      d[i * cols + j] = value
      if (value < rowMin) rowMin = value
    }
    if (rowMin > max) return max + 1
  }
  return at(a.length, b.length)
}

/** Quantos erros aceitar pelo tamanho da palavra: nenhum até 3 letras. */
function allowedEdits(length: number): number {
  if (length <= 3) return 0
  if (length <= 6) return 1
  return 2
}

export interface FuzzyHit {
  word: string
  /** 0 a 1: quanto confiar na troca (1 erro = 0,8; 2 erros = 0,6). */
  confidence: number
}

/**
 * A palavra conhecida mais perto de `word`, ou null. Vale a menor distância
 * de edição dentro do limite; no empate, a que tem mais trigramas em comum.
 */
export function closestWord(word: string, vocabulary: Iterable<string>): FuzzyHit | null {
  const max = allowedEdits(word.length)
  if (max === 0) return null
  let best: string | null = null
  let bestDistance = max + 1
  let bestSimilarity = -1
  for (const known of vocabulary) {
    if (known.length <= 3) continue
    const distance = editDistance(word, known, max)
    if (distance > max || distance > bestDistance) continue
    const similarity = trigramSimilarity(word, known)
    if (distance < bestDistance || similarity > bestSimilarity) {
      best = known
      bestDistance = distance
      bestSimilarity = similarity
    }
  }
  return best === null ? null : { word: best, confidence: 1 - bestDistance * 0.2 }
}
