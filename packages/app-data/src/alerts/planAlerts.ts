/**
 * Avisos que o próprio aparelho agenda (ADR 0049). Puro: recebe o que vem aí e
 * diz o que avisar, quando e que tela abrir. Quem agenda é o app.
 *
 * O aviso é escrito antes, com o que se sabe hoje. Por isso o plano é refeito a
 * cada mudança nos dados, e conta paga some dos próximos avisos.
 */
import {
  addDays,
  instantAt,
  monthName,
  sumCents,
  type LocalDate,
  type UpcomingItem,
} from '@financas/core'

import { formatBRL } from '../lib/format.ts'

export interface AlertSettings {
  /** Fatura e conta cadastrada: antes, no dia e no dia seguinte, se seguir em aberto. */
  bills: boolean
  /** Quantos dias antes do vencimento. */
  daysBefore: 1 | 3
  /** Segunda-feira: a semana que passou. */
  week: boolean
  /** Dia 1º: o mês que fechou. */
  close: boolean
  /** Toda noite: lembrar de lançar. */
  daily: boolean
  /** Hora dos avisos, menos o da noite. Fora dela o app não toca. */
  hour: number
  /** Põe valores no texto. Desligado, eles não aparecem na tela bloqueada. */
  amounts: boolean
}

export const ALERTS_OFF: AlertSettings = {
  bills: false,
  daysBefore: 1,
  week: false,
  close: false,
  daily: false,
  hour: 9,
  amounts: false,
}

/** Para onde o toque leva. Só estes: o aviso nunca abre endereço de fora. */
export const ALERT_ROUTES = ['/contas-a-pagar', '/semana', '/fechamento', '/financin'] as const
export type AlertRoute = (typeof ALERT_ROUTES)[number]

export interface PlannedAlert {
  /** O mesmo aviso tem sempre a mesma chave: agendar de novo troca, não repete. */
  id: string
  at: Date
  title: string
  body: string
  route: AlertRoute
}

/** Até onde agendar. Além disto, só abrindo o app. */
export const ALERT_DAYS = 31
const NIGHT_HOUR = 20

const names = (items: readonly UpcomingItem[]) => {
  const labels = items.map((i) => i.label)
  return labels.length < 3
    ? labels.join(' e ')
    : labels.length === 3
      ? `${labels.slice(0, 2).join(', ')} e ${labels[2] ?? ''}`
      : `${labels.slice(0, 2).join(', ')} e mais ${String(labels.length - 2)}`
}

export function planAlerts({
  settings,
  items,
  now,
  today,
}: {
  settings: AlertSettings
  items: readonly UpcomingItem[]
  now: Date
  today: LocalDate
}): PlannedAlert[] {
  const alerts: PlannedAlert[] = []
  const until = addDays(today, ALERT_DAYS)
  const add = (alert: Omit<PlannedAlert, 'at'>, on: LocalDate, hour = settings.hour) => {
    const at = instantAt(on, hour)
    if (at > now && on <= until) alerts.push({ ...alert, at })
  }

  if (settings.bills) {
    const byDay = new Map<LocalDate, UpcomingItem[]>()
    for (const item of items) {
      // O que se repete sem cadastro é palpite do app: não merece tocar o celular.
      if (item.source !== 'bill' && item.source !== 'statement') continue
      const due = item.lateSince ?? item.on
      byDay.set(due, [...(byDay.get(due) ?? []), item])
    }
    for (const [due, list] of byDay) {
      const what = names(list)
      const one = list.length === 1
      const total = settings.amounts
        ? ` ${one ? 'É' : 'São'} ${list.some((i) => i.estimated) ? 'cerca de ' : ''}${formatBRL(-sumCents(list.map((i) => i.amountCents)))}.`
        : ''
      const count = `${String(list.length)} contas`
      const when = settings.daysBefore === 1 ? 'amanhã' : `em ${String(settings.daysBefore)} dias`
      const route = '/contas-a-pagar'
      add(
        {
          id: `vence:${due}:antes`,
          title: one ? `${what} vence ${when}` : `${count} vencem ${when}`,
          body: one ? `Toque para ver e marcar como paga.${total}` : `${what}.${total}`,
          route,
        },
        addDays(due, -settings.daysBefore),
      )
      add(
        {
          id: `vence:${due}:dia`,
          title: one ? `${what} vence hoje` : `${count} vencem hoje`,
          body: one ? `Já pagou? Toque para marcar.${total}` : `${what}.${total}`,
          route,
        },
        due,
      )
      add(
        {
          id: `vence:${due}:depois`,
          title: one ? `${what} venceu ontem` : `${count} venceram ontem`,
          body: one
            ? `Ainda não achei o pagamento. Se já pagou, marque no app.${total}`
            : `${what}. Se já pagou, marque no app.${total}`,
          route,
        },
        addDays(due, 1),
      )
    }
  }

  for (let n = 0; n <= ALERT_DAYS; n++) {
    const day = addDays(today, n)
    if (settings.week && new Date(`${day}T00:00:00Z`).getUTCDay() === 1) {
      add(
        {
          id: `semana:${day}`,
          title: 'Sua semana está pronta',
          body: 'Quanto saiu, no quê, e como ficou perto do seu normal.',
          route: '/semana',
        },
        day,
      )
    }
    if (settings.close && day.endsWith('-01')) {
      const month = monthName(addDays(day, -1).slice(0, 7))
      add(
        {
          id: `fechou:${day}`,
          title: `${month.charAt(0).toUpperCase()}${month.slice(1)} acabou`,
          body: 'Veja quanto sobrou e escolha o foco do mês novo.',
          route: '/fechamento',
        },
        day,
      )
    }
    if (settings.daily) {
      add(
        {
          id: `noite:${day}`,
          title: 'Faltou lançar algo hoje?',
          body: 'Escreva como falaria: “tacacá 25 no Pix”.',
          route: '/financin',
        },
        day,
        NIGHT_HOUR,
      )
    }
  }
  return alerts.sort((a, b) => a.at.getTime() - b.at.getTime())
}
