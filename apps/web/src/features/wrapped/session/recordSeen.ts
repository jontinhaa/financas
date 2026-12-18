/**
 * A tela de recorde da retrospectiva aparece uma vez por recorde: fechar
 * grava a chave aqui, só neste aparelho (ADR 0036). A chave é o tipo do
 * recorde e o dia em que foi batido, sem valor nem nome de lugar.
 */
import type { LocalDate, RecordKind } from '@financas/core'

const KEY = 'financas:recordes-vistos'
/** Guarda só os mais recentes: recorde velho não volta a ser "recente". */
const MAX_KEYS = 20

export function recordKey(record: RecordKind, achievedOn: LocalDate): string {
  return `${record}:${achievedOn}`
}

function read(): string[] {
  try {
    const value = JSON.parse(localStorage.getItem(KEY) ?? '[]') as unknown
    return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : []
  } catch {
    return []
  }
}

export function wasRecordSeen(key: string): boolean {
  return read().includes(key)
}

export function markRecordSeen(key: string): void {
  try {
    const list = read().filter((k) => k !== key)
    list.push(key)
    localStorage.setItem(KEY, JSON.stringify(list.slice(-MAX_KEYS)))
  } catch {
    // Sem storage: a tela volta na próxima abertura, sem quebrar nada.
  }
}
