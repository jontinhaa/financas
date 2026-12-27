import { prefs } from '../../lib/deviceStorage.ts'

/** Último uso. Fica gravado para valer mesmo se o Android fechar o app. */
let last = Number(prefs.get('ultimo-uso') ?? '0')

export function lastActivity(): number {
  return last
}

export function markActivity(): void {
  last = Date.now()
}

/** Grava ao sair da frente: a cada toque seria escrita demais. */
export function saveActivity(): void {
  prefs.set('ultimo-uso', String(last))
}
