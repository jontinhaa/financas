/** Cartões de padrões (catálogo, seção "padroes"). */
import {
  feesAndInterest,
  heatCalendar,
  noVariableStreak,
  subscriptionChanges,
  topPlaces,
  weekdaySpend,
  weekendVsWeekday,
  type SeriesChange,
} from '@financas/core'
import { lazy } from 'react'

import { formatBRL, formatShortDay } from '@financas/app-data/lib/format.ts'
import { HeatCalendar } from '../charts/HeatCalendar.tsx'
import { BarList, Figure, PanelEmpty, Sentence, Stats } from '../PanelCard.tsx'
import type { PanelContext } from '../panelTypes.ts'
import {
  capitalize,
  formatMonthName,
  formatShortMonth,
  onWeekday,
  percentOf,
  weekdayName,
} from '../panelView.ts'

const MonthBars = lazy(() => import('../charts/MonthBars.tsx'))

const NO_SPENDING = 'Nenhum gasto neste período. Troque o período lá em cima para ver mais.'

/** Segunda primeiro, como o calendário daqui. */
const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0] as const

function times(count: number): string {
  return count === 1 ? '1 vez' : `${String(count)} vezes`
}

function days(count: number): string {
  return count === 1 ? '1 dia' : `${String(count)} dias`
}

export function DiaDaSemana({ ctx }: { ctx: PanelContext }) {
  const w = weekdaySpend(ctx.input, ctx.period)
  const top = w.days.find((d) => d.weekday === w.top)
  if (w.top === null || top === undefined) return <PanelEmpty reason={NO_SPENDING} />
  const ordered = WEEK_ORDER.map((day) => w.days.find((d) => d.weekday === day)).filter(
    (d) => d !== undefined,
  )
  return (
    <>
      <Figure
        value={capitalize(weekdayName(w.top))}
        caption={`é o dia mais caro: ${formatBRL(top.averageCents)} por dia, em média`}
      />
      <MonthBars
        bars={ordered.map((d) => ({
          key: String(d.weekday),
          label: weekdayName(d.weekday).slice(0, 3),
          title: capitalize(weekdayName(d.weekday)),
          cents: d.averageCents,
          highlight: d.weekday === w.top,
        }))}
      />
      <Sentence>
        Em média, você gasta {formatBRL(top.averageCents)} {onWeekday(w.top)}, o dia mais caro do
        período. Dias contados:{' '}
        {ordered.map((d) => `${weekdayName(d.weekday)} ${formatBRL(d.averageCents)}`).join(', ')}.
      </Sentence>
    </>
  )
}

export function FimDeSemana({ ctx }: { ctx: PanelContext }) {
  const w = weekendVsWeekday(ctx.input, ctx.period)
  if (w.weekendDays === 0) {
    return (
      <PanelEmpty reason="O período ainda não teve fim de semana. Troque o período lá em cima." />
    )
  }
  if (w.weekendDailyAverageCents === 0 && w.weekdayDailyAverageCents === 0) {
    return <PanelEmpty reason={NO_SPENDING} />
  }
  const diff = w.weekendDailyAverageCents - w.weekdayDailyAverageCents
  const base = w.weekdayDailyAverageCents
  const pct = base > 0 ? percentOf(Math.abs(diff), base) : null
  return (
    <>
      <Figure
        value={formatBRL(w.weekendDailyAverageCents)}
        caption="por dia no fim de semana, em média"
      />
      <Stats
        items={[
          { label: 'Fim de semana, por dia', value: formatBRL(w.weekendDailyAverageCents) },
          { label: 'Dia útil, por dia', value: formatBRL(w.weekdayDailyAverageCents) },
        ]}
      />
      <Sentence>
        No fim de semana você gasta {formatBRL(w.weekendDailyAverageCents)} por dia; nos dias úteis,{' '}
        {formatBRL(w.weekdayDailyAverageCents)}
        {pct === null || diff === 0
          ? '.'
          : `. Isso é ${String(pct)}% ${diff > 0 ? 'a mais' : 'a menos'} no fim de semana.`}
      </Sentence>
    </>
  )
}

export function Lugares({ ctx }: { ctx: PanelContext }) {
  const places = topPlaces(ctx.input, ctx.period).slice(0, 6)
  const top = places[0]
  if (top === undefined) return <PanelEmpty reason={NO_SPENDING} />
  const max = Math.max(...places.map((p) => p.count), 1)
  return (
    <>
      <Figure value={times(top.count)} caption={`em ${top.label}, o lugar mais frequente`} />
      <BarList
        label="Lugares onde você mais comprou"
        items={places.map((p) => ({
          key: p.key,
          label: p.label,
          value: times(p.count),
          fraction: p.count / max,
          note: `${formatBRL(p.totalCents)} no total, a última em ${formatShortDay(p.lastOn)}`,
        }))}
      />
      <Sentence>
        Você voltou {times(top.count)} em {top.label} e gastou {formatBRL(top.totalCents)} lá no
        período.
      </Sentence>
    </>
  )
}

export function JurosETarifas({ ctx }: { ctx: PanelContext }) {
  const f = feesAndInterest(ctx.input, ctx.period)
  if (f.totalCents === 0) {
    return (
      <>
        <Figure value={formatBRL(0)} caption="em juros e tarifas" />
        <Sentence>Nenhum juro nem tarifa no período. Continue assim.</Sentence>
      </>
    )
  }
  return (
    <>
      <Figure
        value={formatBRL(f.totalCents)}
        caption={`em juros e tarifas, em ${times(f.items.length)}`}
      />
      {f.byMonth.length > 1 && (
        <MonthBars
          bars={f.byMonth.map((m) => ({
            key: m.month,
            label: formatShortMonth(m.month),
            title: formatMonthName(m.month),
            cents: m.cents,
          }))}
        />
      )}
      <Sentence>
        Foram {formatBRL(f.totalCents)} em juros e tarifas no período
        {f.byMonth.length > 1
          ? `: ${f.byMonth.map((m) => `${formatMonthName(m.month)} ${formatBRL(m.cents)}`).join(', ')}.`
          : '.'}{' '}
        Pagar a fatura inteira até o vencimento evita os juros.
      </Sentence>
    </>
  )
}

export function CalendarioDeCalor({ ctx }: { ctx: PanelContext }) {
  const h = heatCalendar(ctx.input, ctx.period)
  if (h.maxDay === null) return <PanelEmpty reason={NO_SPENDING} />
  const quiet = h.days.filter((d) => d.cents === 0).length
  return (
    <>
      <Figure
        value={formatShortDay(h.maxDay.date)}
        caption={`o dia mais pesado: ${formatBRL(h.maxDay.cents)}`}
      />
      <HeatCalendar data={h} />
      <Sentence>
        O dia mais pesado foi {formatShortDay(h.maxDay.date)}, com {formatBRL(h.maxDay.cents)}. Sem
        gasto: {days(quiet)} de {days(h.days.length)}.
      </Sentence>
    </>
  )
}

function changeLine(c: SeriesChange): string {
  if (c.fromCents === null) return `${formatBRL(c.toCents)} desde ${formatShortDay(c.on)}`
  return `de ${formatBRL(c.fromCents)} para ${formatBRL(c.toCents)} em ${formatShortDay(c.on)}`
}

export function AssinaturasMudaram({ ctx }: { ctx: PanelContext }) {
  const s = subscriptionChanges(ctx.input)
  const groups = [
    { key: 'novas', title: 'Novas', items: s.added },
    { key: 'subiram', title: 'Subiram de preço', items: s.priceUp },
    { key: 'desceram', title: 'Desceram de preço', items: s.priceDown },
  ].filter((g) => g.items.length > 0)
  const count = s.added.length + s.priceUp.length + s.priceDown.length
  if (count === 0) {
    return (
      <PanelEmpty reason="Nenhuma assinatura nova nem mudança de preço nas contas que voltam." />
    )
  }
  return (
    <>
      <Figure
        value={String(count)}
        caption={count === 1 ? 'mudança nas assinaturas' : 'mudanças nas assinaturas'}
      />
      {groups.map((g) => (
        <div key={g.key} className="flex flex-col gap-1.5">
          <h4 className="text-xs font-medium text-muted-foreground">{g.title}</h4>
          <ul className="flex flex-col gap-1.5 text-sm">
            {g.items.map((c) => (
              <li key={`${g.key}-${c.key}`} className="flex flex-col">
                <span className="truncate">{c.label}</span>
                <span className="text-xs text-muted-foreground tabular-nums">{changeLine(c)}</span>
              </li>
            ))}
          </ul>
        </div>
      ))}
      <Sentence>
        {s.added.length} {s.added.length === 1 ? 'nova' : 'novas'}, {s.priceUp.length}{' '}
        {s.priceUp.length === 1 ? 'subiu' : 'subiram'} e {s.priceDown.length}{' '}
        {s.priceDown.length === 1 ? 'desceu' : 'desceram'} de preço. Confira em Contas que voltam.
      </Sentence>
    </>
  )
}

export function SequenciaSemGastar({ ctx }: { ctx: PanelContext }) {
  const s = noVariableStreak(ctx.input)
  if (s.bestDays === 0 && s.currentDays === 0) {
    return <PanelEmpty reason="Ainda não teve um dia inteiro sem gasto variável." />
  }
  return (
    <>
      <Figure value={days(s.currentDays)} caption="seguidos sem gasto variável, até hoje" />
      <Sentence>
        {s.currentDays === 0
          ? 'Hoje já teve gasto variável. '
          : `A sequência começou em ${s.currentSince === null ? 'hoje' : formatShortDay(s.currentSince)}. `}
        {s.bestFrom !== null && s.bestTo !== null
          ? `O recorde é ${days(s.bestDays)}, de ${formatShortDay(s.bestFrom)} a ${formatShortDay(s.bestTo)}.`
          : ''}
      </Sentence>
    </>
  )
}
