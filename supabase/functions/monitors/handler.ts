/**
 * Rodada dos vigias (ADR 0009 e 0017). Quem chama é o pg_cron, a cada 15
 * minutos, com o header x-monitors-secret; não há pessoa logada.
 *
 * Para cada pessoa com algum vigia ligado: lê o retrato (monitor_snapshot),
 * roda os vigias do core e grava os avisos (save_alerts, que ignora a chave
 * repetida). A falha de uma pessoa não derruba as outras. O log só conta:
 * nunca id, valor, descrição ou texto de aviso.
 */
import {
  localClock,
  monitorWindow,
  runMonitors,
  toMonitorInput,
  type AlertDraft,
} from '../../../packages/core/src/monitors/index.ts'
import { errorResponse, jsonResponse } from '../_shared/http.ts'

/** Segredo curto demais é tratado como ausente (falha fechada). */
export const MIN_SECRET_LENGTH = 16

/** Avisos por chamada ao save_alerts (o banco recusa lote acima de 200). */
export const SAVE_BATCH = 100

export interface MonitorStore {
  listUsers(): Promise<string[]>
  loadSnapshot(userId: string, window: { from: string; until: string }): Promise<unknown>
  /** Devolve quantos avisos eram novos. */
  saveAlerts(userId: string, drafts: readonly AlertDraft[]): Promise<number>
}

export interface MonitorsDeps {
  /** MONITORS_SECRET; sem ele, nada roda. */
  secret: string | undefined
  /** Abre o acesso ao banco só dentro da requisição. */
  openStore(): MonitorStore
  now(): Date
  log(message: string): void
}

const encoder = new TextEncoder()

/** Compara em tempo constante (pelo hash, que tem sempre o mesmo tamanho). */
async function sameSecret(given: string, expected: string): Promise<boolean> {
  const [a, b] = await Promise.all([
    crypto.subtle.digest('SHA-256', encoder.encode(given)),
    crypto.subtle.digest('SHA-256', encoder.encode(expected)),
  ])
  const x = new Uint8Array(a)
  const y = new Uint8Array(b)
  let diff = 0
  for (let i = 0; i < x.length; i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0)
  return diff === 0
}

export function createMonitorsHandler(deps: MonitorsDeps) {
  // Servidor para servidor: sem CORS.
  const noCors = new Headers()

  return async (req: Request): Promise<Response> => {
    if (req.method !== 'POST') return errorResponse('method_not_allowed', noCors)

    const expected = deps.secret
    if (expected === undefined || expected.length < MIN_SECRET_LENGTH) {
      deps.log('monitors: MONITORS_SECRET ausente')
      return errorResponse('internal', noCors)
    }
    const given = req.headers.get('x-monitors-secret')
    if (given === null || !(await sameSecret(given, expected))) {
      return errorResponse('unauthorized', noCors)
    }

    try {
      const store = deps.openStore()
      const clock = localClock(deps.now())
      const window = monitorWindow(clock.date)
      const users = await store.listUsers()
      let created = 0
      let failed = 0
      for (const userId of users) {
        try {
          const input = toMonitorInput(await store.loadSnapshot(userId, window), clock)
          const drafts = runMonitors(input)
          for (let start = 0; start < drafts.length; start += SAVE_BATCH) {
            created += await store.saveAlerts(userId, drafts.slice(start, start + SAVE_BATCH))
          }
        } catch {
          failed += 1
        }
      }
      deps.log(
        `monitors: ${String(users.length)} pessoas, ${String(created)} avisos novos, ${String(failed)} falhas`,
      )
      return jsonResponse(200, { ok: true, users: users.length, created, failed }, noCors)
    } catch {
      deps.log('monitors: falha interna')
      return errorResponse('internal', noCors)
    }
  }
}
