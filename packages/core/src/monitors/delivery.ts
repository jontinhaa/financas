/**
 * Entrega dos avisos dos vigias pelo Telegram (ADR 0017, fatia 7b): o horário
 * de silêncio e o texto da mensagem. Com um aviso, vai a fala do personagem
 * como no app; com vários, um resumo só, sem emoji em cada item (a regra de no
 * máximo um emoji por mensagem vale para o resumo também).
 */
import { renderAlert, type RenderContext } from './catalog.ts'
import { normalizeLocalTime } from './schedule.ts'
import type { AlertPayload } from './payload.ts'

/** Limite de texto de uma mensagem do Telegram. */
export const TELEGRAM_TEXT_LIMIT = 4096

/**
 * Se o relógio de Belém ("HH:MM") está no silêncio [início, fim). O intervalo
 * pode virar a meia-noite (22:00 às 07:00). Início igual ao fim = sem silêncio.
 */
export function isQuietTime(clock: string, start: string, end: string): boolean {
  const now = normalizeLocalTime(clock)
  const from = normalizeLocalTime(start)
  const until = normalizeLocalTime(end)
  if (from === until) return false
  if (from < until) return now >= from && now < until
  return now >= from || now < until
}

export interface DigestAlert {
  payload: AlertPayload
}

const DIGEST_END = 'Tudo também está em Avisos, no app.'

function moreText(count: number): string {
  return count === 1
    ? '…e mais 1 aviso: confere em Avisos, no app.'
    : `…e mais ${String(count)} avisos: confere em Avisos, no app.`
}

/**
 * O texto da mensagem. Vazio se não houver aviso. Nunca passa do limite do
 * Telegram: o que não cabe vira "…e mais N avisos".
 */
export function renderTelegramDigest(
  alerts: readonly DigestAlert[],
  ctx: RenderContext,
  limit = TELEGRAM_TEXT_LIMIT,
): string {
  const [only] = alerts
  if (only === undefined) return ''
  if (alerts.length === 1) {
    const rendered = renderAlert(only.payload, ctx)
    return cut(`${rendered.persona.name}: ${rendered.title}\n${rendered.body}`, limit)
  }

  const header = `${String(alerts.length)} avisos dos vigias:`
  const items = alerts.map((alert) => {
    const rendered = renderAlert(alert.payload, ctx, { emoji: false })
    return `${rendered.persona.name}: ${rendered.title}\n${rendered.body}`
  })

  const parts = [header]
  for (let i = 0; i < items.length; i++) {
    const item = items[i] ?? ''
    const rest = items.length - i - 1
    const tail = rest === 0 ? DIGEST_END : moreText(rest)
    // Cabe este item e, depois dele, o fecho (ou o "…e mais")?
    const fits = [...parts, item, tail].join('\n\n').length <= limit
    if (!fits) {
      parts.push(moreText(items.length - i))
      return cut(parts.join('\n\n'), limit)
    }
    parts.push(item)
  }
  parts.push(DIGEST_END)
  return cut(parts.join('\n\n'), limit)
}

/** Garantia final: nunca passa do limite, mesmo com um aviso só enorme. */
function cut(text: string, limit: number): string {
  if (text.length <= limit) return text
  return `${text.slice(0, limit - 1)}…`
}
