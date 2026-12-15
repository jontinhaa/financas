/**
 * Os "Não é" da baixa sugerida (ADR 0028), guardados só neste aparelho: o par
 * (reembolso, entrada) que a pessoa recusou não volta a ser perguntado. Só
 * ids, nada de nome ou valor. Perder a lista só repete a pergunta.
 */
const KEY = 'financas:baixas-recusadas'
/** Guarda os mais recentes: a lista não cresce sem fim. */
const MAX_PAIRS = 200

export function readDismissedSettlements(): Set<string> {
  try {
    const raw = localStorage.getItem(KEY)
    const parsed: unknown = raw === null ? [] : JSON.parse(raw)
    return new Set(
      Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : [],
    )
  } catch {
    return new Set()
  }
}

export function dismissSettlement(pairKey: string): void {
  try {
    const pairs = [...readDismissedSettlements(), pairKey].slice(-MAX_PAIRS)
    localStorage.setItem(KEY, JSON.stringify(pairs))
  } catch {
    // Sem storage (aba privada cheia): a pergunta só volta na próxima visita.
  }
}
