/**
 * Rodada dos vigias (ADR 0009 e 0017). Quem chama é o pg_cron, a cada 15
 * minutos, com o header x-monitors-secret; não há pessoa logada.
 *
 * Para cada pessoa com algum vigia ligado: lê o retrato (monitor_snapshot),
 * roda os vigias do core e grava os avisos (save_alerts, que ignora a chave
 * repetida). Depois, entrega pelo Telegram os avisos com esse canal (fatia
 * 7b): fora do horário de silêncio, num resumo só, e devolvendo para a fila
 * se o envio falhar. A falha de uma pessoa não derruba as outras. O log só
 * conta: nunca id, valor, descrição ou texto de aviso.
 */
import {
  alertPayloadSchema,
  isQuietTime,
  localClock,
  monitorWindow,
  renderTelegramDigest,
  runMonitors,
  toMonitorInput,
  withSeriesStatus,
  type AlertDraft,
  type DigestAlert,
  type LocalClock,
} from '../../../packages/core/src/monitors/index.ts'
import { errorResponse, jsonResponse } from '../_shared/http.ts'
import { sameSecret, usableSecret } from '../_shared/secret.ts'
import { sha256Hex } from '../_shared/sha256.ts'
import { money } from '../telegram/format.ts'
import { wishReminderKeyboard, type InlineKeyboard } from '../telegram/messages.ts'

/**
 * Lembretes da geladeira por rodada: cada um vai numa mensagem própria, com
 * os botões (ADR 0026). O que passar disso vai no resumo, sem botão.
 */
export const MAX_WISH_MESSAGES = 3

/** Avisos por chamada ao save_alerts (o banco recusa lote acima de 200). */
export const SAVE_BATCH = 100

export interface DeliveryTarget {
  userId: string
  chatId: number
  /** "HH:MM", em Belém. */
  quietStart: string
  quietEnd: string
}

/** Avisos reivindicados para o Telegram, com os nomes que o texto cita. */
export interface ClaimedAlerts {
  alerts: { id: string; payload: unknown }[]
  categories: Record<string, string>
  accounts: Record<string, string>
  transactions: Record<string, string>
  /** Nome dos desejos citados (geladeira, ADR 0026). */
  wishes: Record<string, string>
}

export interface MonitorStore {
  listUsers(): Promise<string[]>
  loadSnapshot(userId: string, window: { from: string; until: string }): Promise<unknown>
  /** Devolve quantos avisos eram novos. */
  saveAlerts(userId: string, drafts: readonly AlertDraft[]): Promise<number>
  /** Pessoas com chat vinculado e aviso para receber pelo Telegram. */
  deliveryTargets(): Promise<DeliveryTarget[]>
  /** Marca como enviados (no máximo 30) e devolve os avisos. */
  claimTelegramAlerts(userId: string): Promise<ClaimedAlerts>
  /** O envio falhou: os avisos voltam para a fila. */
  releaseTelegramAlerts(userId: string, ids: readonly string[]): Promise<void>
}

/** Manda uma mensagem de texto para um chat. Nunca lança: falha vira false. */
export interface TelegramNotifier {
  send(chatId: number, text: string, keyboard?: InlineKeyboard): Promise<boolean>
}

export interface MonitorsDeps {
  /** MONITORS_SECRET; sem ele, nada roda. */
  secret: string | undefined
  /** Abre o acesso ao banco só dentro da requisição. */
  openStore(): MonitorStore
  now(): Date
  log(message: string): void
  /** Sem TELEGRAM_BOT_TOKEN, null: a entrega é pulada e o resto da rodada segue. */
  notifier: TelegramNotifier | null
}

interface DeliveryCount {
  sent: number
  quiet: number
  failed: number
  /** Envio falhou e a devolução também: avisos fora do Telegram, só no app. */
  stuck: number
}

/** Resultado de uma pessoa: quantos foram, falha devolvida à fila ou presa. */
type SendResult = number | 'failed' | 'stuck'

/** O texto do aviso usa os nomes reivindicados junto; o que sumiu ganha um nome neutro. */
function renderContext(claimed: ClaimedAlerts) {
  return {
    money,
    categoryName: (id: string) => claimed.categories[id] ?? 'uma categoria',
    accountName: (id: string) => claimed.accounts[id],
    transactionLabel: (id: string) => claimed.transactions[id],
    wishLabel: (id: string) => claimed.wishes[id],
  }
}

interface Outgoing {
  ids: string[]
  text: string
  keyboard?: InlineKeyboard
}

/**
 * As mensagens de uma pessoa: cada lembrete da geladeira sozinho, com os
 * botões (até MAX_WISH_MESSAGES), e o resto num resumo só.
 */
function messagesOf(claimed: ClaimedAlerts): Outgoing[] {
  const ctx = renderContext(claimed)
  const digest: { id: string; alert: DigestAlert }[] = []
  const out: Outgoing[] = []
  for (const alert of claimed.alerts) {
    const parsed = alertPayloadSchema.safeParse(alert.payload)
    // Payload fora do formato não vai ao Telegram; o aviso continua no app.
    if (!parsed.success) continue
    const payload = parsed.data
    if (payload.type === 'wish_check' && out.length < MAX_WISH_MESSAGES) {
      out.push({
        ids: [alert.id],
        text: renderTelegramDigest([{ payload }], ctx),
        keyboard: wishReminderKeyboard(payload.wishId),
      })
      continue
    }
    digest.push({ id: alert.id, alert: { payload } })
  }
  if (digest.length > 0) {
    out.push({
      ids: digest.map((d) => d.id),
      text: renderTelegramDigest(
        digest.map((d) => d.alert),
        ctx,
      ),
    })
  }
  return out.filter((m) => m.text !== '')
}

/**
 * Manda as mensagens dos avisos já reivindicados. O que falhar depois do claim
 * (texto, envio) volta para a fila: aviso marcado como enviado sem ter saído
 * se perderia. Se a devolução também falhar, os avisos ficam só no app
 * ('stuck'), e o log conta quantas pessoas ficaram assim.
 */
async function sendClaimed(
  store: MonitorStore,
  notifier: TelegramNotifier,
  target: DeliveryTarget,
  claimed: ClaimedAlerts,
): Promise<SendResult> {
  let pending = claimed.alerts.map((alert) => alert.id)
  let sent = 0
  try {
    const messages = messagesOf(claimed)
    // Payload fora do formato fica fora do Telegram, mas continua marcado
    // (como antes): só volta à fila o que deveria ter saído.
    pending = messages.flatMap((m) => m.ids)
    for (const message of messages) {
      if (!(await notifier.send(target.chatId, message.text, message.keyboard))) continue
      sent += message.ids.length
      pending = pending.filter((id) => !message.ids.includes(id))
    }
    if (pending.length === 0) return sent
  } catch {
    // Segue para a devolução abaixo.
  }
  try {
    await store.releaseTelegramAlerts(target.userId, pending)
    return 'failed'
  } catch {
    return 'stuck'
  }
}

async function deliver(
  store: MonitorStore,
  notifier: TelegramNotifier,
  clock: LocalClock,
): Promise<DeliveryCount> {
  const count: DeliveryCount = { sent: 0, quiet: 0, failed: 0, stuck: 0 }
  for (const target of await store.deliveryTargets()) {
    try {
      if (isQuietTime(clock.time, target.quietStart, target.quietEnd)) {
        count.quiet += 1
        continue
      }
      const claimed = await store.claimTelegramAlerts(target.userId)
      const sent = await sendClaimed(store, notifier, target, claimed)
      if (sent === 'failed') count.failed += 1
      else if (sent === 'stuck') {
        count.failed += 1
        count.stuck += 1
      } else count.sent += sent
    } catch {
      count.failed += 1
    }
  }
  return count
}

export function createMonitorsHandler(deps: MonitorsDeps) {
  // Servidor para servidor: sem CORS.
  const noCors = new Headers()

  return async (req: Request): Promise<Response> => {
    if (req.method !== 'POST') return errorResponse('method_not_allowed', noCors)

    const expected = deps.secret
    if (!usableSecret(expected)) {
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
          const snapshot = toMonitorInput(await store.loadSnapshot(userId, window), clock)
          // As decisões sobre as séries vêm em hash (ADR 0027): casa antes de rodar.
          const input = await withSeriesStatus(snapshot, userId, sha256Hex)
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

      let delivery: DeliveryCount = { sent: 0, quiet: 0, failed: 0, stuck: 0 }
      if (deps.notifier === null) {
        deps.log('monitors: TELEGRAM_BOT_TOKEN ausente, entrega pelo Telegram pulada')
      } else {
        try {
          delivery = await deliver(store, deps.notifier, clock)
        } catch {
          delivery = { ...delivery, failed: delivery.failed + 1 }
        }
        deps.log(
          `monitors: telegram ${String(delivery.sent)} avisos enviados, ${String(delivery.quiet)} em silêncio, ${String(delivery.failed)} falhas`,
        )
        if (delivery.stuck > 0) {
          deps.log(
            `monitors: telegram ${String(delivery.stuck)} pessoas com avisos presos (envio e devolução falharam), só no app`,
          )
        }
      }
      return jsonResponse(
        200,
        { ok: true, users: users.length, created, failed, telegram: delivery },
        noCors,
      )
    } catch {
      deps.log('monitors: falha interna')
      return errorResponse('internal', noCors)
    }
  }
}
