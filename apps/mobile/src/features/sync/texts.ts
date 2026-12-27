import type { LedgerSyncStatus } from '@financas/app-data/offline/offlineLedgerGateway.ts'
import { addDays, APP_TIME_ZONE, toLocalDate } from '@financas/core'

const hour = new Intl.DateTimeFormat('pt-BR', {
  hour: '2-digit',
  minute: '2-digit',
  timeZone: APP_TIME_ZONE,
})
const day = new Intl.DateTimeFormat('pt-BR', {
  day: 'numeric',
  month: 'short',
  timeZone: APP_TIME_ZONE,
})

/** "14:32", "ontem, 14:32" ou "21 de dez., 14:32". */
export function momentText(iso: string, now: Date): string {
  const at = new Date(iso)
  const on = toLocalDate(at)
  const today = toLocalDate(now)
  const time = hour.format(at)
  if (on === today) return time
  if (on === addDays(today, -1)) return `ontem, ${time}`
  return `${day.format(at)}, ${time}`
}

/** O que se perde ao sair com coisa por enviar. */
export const lossText = (waiting: number): string =>
  waiting === 1
    ? 'Uma mudança feita aqui ainda não subiu. Se você sair agora, ela se perde.'
    : `${String(waiting)} mudanças feitas aqui ainda não subiram. Se você sair agora, elas se perdem.`

export interface SyncNoteText {
  tone: 'quiet' | 'warning'
  text: string
}

/** O recado da sincronização; null quando está tudo em dia, que é o normal. */
export function syncNote(status: LedgerSyncStatus, now: Date): SyncNoteText | null {
  const refused = status.pending.filter((p) => p.refused !== null).length
  if (refused > 0) {
    return {
      tone: 'warning',
      text:
        refused === 1 ? 'Um lançamento não foi aceito' : `${refused} lançamentos não foram aceitos`,
    }
  }
  const waiting = status.pending.length + status.waitingBills
  const count =
    waiting === 0
      ? null
      : waiting === 1
        ? '1 aguardando envio'
        : `${String(waiting)} aguardando envio`
  if (status.offline) {
    const since =
      status.syncedAt === null
        ? 'Sem internet'
        : `Sem internet, dados de ${momentText(status.syncedAt, now)}`
    return { tone: 'quiet', text: count === null ? since : `${since} · ${count}` }
  }
  // Com internet, a fila anda em segundos: só fala do que ficou para trás.
  const stuck = status.pending.some((p) => p.attempts > 1)
  return stuck && count !== null ? { tone: 'quiet', text: count } : null
}
