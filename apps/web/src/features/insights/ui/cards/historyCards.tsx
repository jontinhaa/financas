/** Cartões do histórico (catálogo, seção "historico"). */
import {
  achievements,
  biggestPayment,
  biggestPurchase,
  categoryRanking,
  firstAndLast,
  heaviestMonths,
  monthOf,
  records,
  resolvePeriod,
  sameMonthLastYear,
  topPlaces,
  type NotableTransaction,
} from '@financas/core'
import { Check } from 'lucide-react'
import { useId, useMemo, useState } from 'react'

import { Label } from '../../../../components/ui/label.tsx'
import { NativeSelect } from '../../../../components/ui/select.tsx'
import { formatBRL, formatShortDay } from '@financas/app-data/lib/format.ts'
import { BarList, Figure, PanelEmpty, Sentence } from '../PanelCard.tsx'
import type { PanelContext } from '../panelTypes.ts'
import {
  accountName,
  capitalize,
  categoryName,
  formatMonthName,
  OTHER_COLOR,
} from '../panelView.ts'
import { versus } from './cardText.ts'

const NO_SPENDING = 'Nenhum gasto neste período. Troque o período lá em cima para ver mais.'

function times(count: number): string {
  return count === 1 ? '1 vez' : `${String(count)} vezes`
}

function Notable({
  ctx,
  item,
  kind,
}: {
  ctx: PanelContext
  item: NotableTransaction
  kind: string
}) {
  return (
    <>
      <Figure value={formatBRL(item.cents)} caption={item.description} />
      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
        <div>
          <dt className="text-xs text-muted-foreground">Dia</dt>
          <dd>{formatShortDay(item.occurredOn)}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Conta</dt>
          <dd className="truncate">{accountName(ctx.input, item.accountId)}</dd>
        </div>
        <div className="col-span-2">
          <dt className="text-xs text-muted-foreground">Categoria</dt>
          <dd className="truncate">{categoryName(ctx.input, item.categoryId)}</dd>
        </div>
      </dl>
      <Sentence>
        {kind} do período foi {item.description}, {formatBRL(item.cents)} em{' '}
        {formatShortDay(item.occurredOn)}.
      </Sentence>
    </>
  )
}

export function CompraMaisCara({ ctx }: { ctx: PanelContext }) {
  const item = biggestPurchase(ctx.input, ctx.period)
  if (item === null) return <PanelEmpty reason={NO_SPENDING} />
  return <Notable ctx={ctx} item={item} kind="A compra mais cara" />
}

export function MaiorPagamento({ ctx }: { ctx: PanelContext }) {
  const item = biggestPayment(ctx.input, ctx.period)
  if (item === null) {
    return <PanelEmpty reason="Nenhum Pix ou boleto saiu das contas neste período." />
  }
  return <Notable ctx={ctx} item={item} kind="O maior pagamento" />
}

export function MesesMaisPesados({ ctx }: { ctx: PanelContext }) {
  const months = heaviestMonths(ctx.input, ctx.period).filter((m) => m.cents > 0)
  const top = months[0]
  if (top === undefined) return <PanelEmpty reason={NO_SPENDING} />
  const shown = months.slice(0, 6)
  return (
    <>
      <Figure
        value={capitalize(formatMonthName(top.month))}
        caption={`o mês mais pesado: ${formatBRL(top.cents)}`}
      />
      <BarList
        label="Meses do mais pesado para o mais leve"
        items={shown.map((m) => ({
          key: m.month,
          label: `${capitalize(formatMonthName(m.month))} de ${m.month.slice(0, 4)}`,
          value: formatBRL(m.cents),
          fraction: m.cents / top.cents,
          color: m.month === top.month ? 'var(--chart-1)' : OTHER_COLOR,
        }))}
      />
      <Sentence>
        {capitalize(formatMonthName(top.month))} de {top.month.slice(0, 4)} foi o mês mais pesado do
        período, com {formatBRL(top.cents)}.
      </Sentence>
    </>
  )
}

export function MesmoMesAnoPassado({ ctx }: { ctx: PanelContext }) {
  const s = sameMonthLastYear(ctx.input, monthOf(ctx.input.today))
  const lastYear = `${formatMonthName(s.lastYearMonth)} de ${s.lastYearMonth.slice(0, 4)}${s.untilDay === null ? '' : ` até o dia ${String(s.untilDay)}`}`
  if (s.lastYearTotalCents === 0) {
    return <PanelEmpty reason={`O histórico ainda não tem gastos em ${lastYear}.`} />
  }
  const rows = s.categories.slice(0, 5)
  const max = Math.max(...rows.map((r) => Math.max(r.cents, r.lastYearCents)), 1)
  return (
    <>
      <Figure
        value={formatBRL(s.totalCents)}
        caption={`até hoje, contra ${formatBRL(s.lastYearTotalCents)} em ${lastYear}`}
      />
      <div aria-hidden className="flex gap-4 text-xs text-muted-foreground">
        <span className="flex items-center gap-1.5">
          <span className="size-2.5 rounded-full" style={{ background: 'var(--chart-1)' }} /> Este
          ano
        </span>
        <span className="flex items-center gap-1.5">
          <span className="size-2.5 rounded-full" style={{ background: OTHER_COLOR }} /> Ano passado
        </span>
      </div>
      <ul aria-label="Categorias nos dois anos" className="flex flex-col gap-3">
        {rows.map((r) => (
          <li key={r.categoryId ?? 'sem-categoria'} className="flex flex-col gap-1 text-sm">
            <div className="flex items-baseline justify-between gap-3">
              <span className="truncate">{categoryName(ctx.input, r.categoryId)}</span>
              <span className="shrink-0 tabular-nums">
                {formatBRL(r.cents)}{' '}
                <span className="text-muted-foreground">({formatBRL(r.lastYearCents)} antes)</span>
              </span>
            </div>
            <div aria-hidden className="flex flex-col gap-0.5">
              <div
                className="h-1.5 rounded-full"
                style={{ width: `${String((r.cents / max) * 100)}%`, background: 'var(--chart-1)' }}
              />
              <div
                className="h-1.5 rounded-full"
                style={{
                  width: `${String((r.lastYearCents / max) * 100)}%`,
                  background: OTHER_COLOR,
                }}
              />
            </div>
          </li>
        ))}
      </ul>
      <Sentence>
        Este mês, até hoje, você gastou {formatBRL(s.totalCents)},{' '}
        {versus(s.totalCents - s.lastYearTotalCents, `em ${lastYear}`)}.
      </Sentence>
    </>
  )
}

export function Recordes({ ctx }: { ctx: PanelContext }) {
  const r = records(ctx.input)
  const rows: { key: string; label: string; value: string; detail: string; recent: boolean }[] = []
  if (r.biggestDay !== null) {
    rows.push({
      key: 'dia',
      label: 'Dia mais gastão',
      value: formatBRL(r.biggestDay.value.cents),
      detail: formatShortDay(r.biggestDay.value.date),
      recent: r.biggestDay.isRecent,
    })
  }
  if (r.biggestPurchase !== null) {
    rows.push({
      key: 'compra',
      label: 'Maior compra',
      value: formatBRL(r.biggestPurchase.value.cents),
      detail: `${r.biggestPurchase.value.description}, ${formatShortDay(r.biggestPurchase.value.occurredOn)}`,
      recent: r.biggestPurchase.isRecent,
    })
  }
  if (r.heaviestMonth !== null) {
    rows.push({
      key: 'mes-pesado',
      label: 'Mês mais pesado',
      value: formatBRL(r.heaviestMonth.value.cents),
      detail: `${formatMonthName(r.heaviestMonth.value.month)} de ${r.heaviestMonth.value.month.slice(0, 4)}`,
      recent: r.heaviestMonth.isRecent,
    })
  }
  if (r.lightestMonth !== null) {
    rows.push({
      key: 'mes-leve',
      label: 'Mês mais leve',
      value: formatBRL(r.lightestMonth.value.cents),
      detail: `${formatMonthName(r.lightestMonth.value.month)} de ${r.lightestMonth.value.month.slice(0, 4)}`,
      recent: r.lightestMonth.isRecent,
    })
  }
  if (r.longestStreak !== null) {
    rows.push({
      key: 'sequencia',
      label: 'Maior sequência sem gasto variável',
      value: `${String(r.longestStreak.value.days)} dias`,
      detail: `${formatShortDay(r.longestStreak.value.from)} a ${formatShortDay(r.longestStreak.value.to)}`,
      recent: r.longestStreak.isRecent,
    })
  }
  const first = rows[0]
  if (first === undefined) return <PanelEmpty reason="Ainda não tem gasto no histórico." />
  const recent = rows.filter((row) => row.recent).length
  return (
    <>
      <Figure value={first.value} caption={`${first.label.toLowerCase()}, em ${first.detail}`} />
      <ul aria-label="Recordes" className="flex flex-col divide-y divide-border text-sm">
        {rows.map((row) => (
          <li
            key={row.key}
            className="flex items-baseline justify-between gap-3 py-2 first:pt-0 last:pb-0"
          >
            <span className="flex min-w-0 flex-col">
              <span className="flex items-center gap-2">
                {row.label}
                {row.recent && (
                  <span className="rounded-full bg-secondary px-2 py-0.5 text-xs font-medium text-secondary-foreground">
                    Novo
                  </span>
                )}
              </span>
              <span className="truncate text-xs text-muted-foreground">{row.detail}</span>
            </span>
            <span className="shrink-0 tabular-nums">{row.value}</span>
          </li>
        ))}
      </ul>
      <Sentence>
        {recent === 0
          ? 'Nenhum recorde batido nos últimos 7 dias.'
          : `${String(recent)} ${recent === 1 ? 'recorde batido' : 'recordes batidos'} nos últimos 7 dias, marcados como novos.`}
      </Sentence>
    </>
  )
}

export function PrimeiraEUltima({ ctx }: { ctx: PanelContext }) {
  const id = useId()
  const options = useMemo(() => {
    const all = resolvePeriod('all', ctx.input.today, ctx.input.firstActivity)
    const places = topPlaces(ctx.input, all)
      .slice(0, 10)
      .map((p) => ({
        value: `lugar:${p.key}`,
        label: p.label,
        subject: { kind: 'place' as const, key: p.key },
      }))
    const categories = categoryRanking(ctx.input, all)
      .items.filter((i) => i.categoryId !== null && i.cents > 0)
      .slice(0, 10)
      .map((i) => ({
        value: `categoria:${i.categoryId ?? ''}`,
        label: categoryName(ctx.input, i.categoryId),
        subject: { kind: 'category' as const, categoryId: i.categoryId ?? '' },
      }))
    return { places, categories }
  }, [ctx.input])
  const all = [...options.places, ...options.categories]
  const [picked, setPicked] = useState<string | null>(null)
  const chosen = all.find((o) => o.value === picked) ?? all[0]
  if (chosen === undefined) return <PanelEmpty reason="Ainda não tem gasto no histórico." />
  const result = firstAndLast(ctx.input, chosen.subject)
  return (
    <>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={id}>Lugar ou categoria</Label>
        <NativeSelect
          id={id}
          value={chosen.value}
          onChange={(e) => {
            setPicked(e.target.value)
          }}
        >
          {options.places.length > 0 && (
            <optgroup label="Lugares">
              {options.places.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </optgroup>
          )}
          {options.categories.length > 0 && (
            <optgroup label="Categorias">
              {options.categories.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </optgroup>
          )}
        </NativeSelect>
      </div>
      {result === null ? (
        <PanelEmpty reason={`Nenhum gasto em ${chosen.label} até hoje.`} />
      ) : (
        <>
          <Figure
            value={times(result.count)}
            caption={`em ${chosen.label}, somando ${formatBRL(result.totalCents)}`}
          />
          <Sentence>
            A primeira vez foi em {formatShortDay(result.firstOn)} de {result.firstOn.slice(0, 4)} e
            a última em {formatShortDay(result.lastOn)} de {result.lastOn.slice(0, 4)}.
          </Sentence>
        </>
      )}
    </>
  )
}

export function Conquistas({ ctx }: { ctx: PanelContext }) {
  const list = achievements(ctx.input)
  const unlocked = list.filter((a) => a.unlockedOn !== null).length
  return (
    <>
      <Figure
        value={`${String(unlocked)} de ${String(list.length)}`}
        caption="conquistas liberadas"
      />
      <ul aria-label="Conquistas" className="grid gap-2 sm:grid-cols-2">
        {list.map((a) => {
          const done = a.unlockedOn !== null
          return (
            <li
              key={a.id}
              className="flex items-start gap-3 rounded-xl border px-3 py-2.5 text-sm"
              data-unlocked={done ? '' : undefined}
            >
              <span
                aria-hidden
                className={
                  done
                    ? 'mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground'
                    : 'mt-0.5 size-5 shrink-0 rounded-full border border-input'
                }
              >
                {done && <Check className="size-3.5" />}
              </span>
              <span className="flex min-w-0 flex-col">
                <span className={done ? '' : 'text-muted-foreground'}>{a.title}</span>
                <span className="text-xs text-muted-foreground tabular-nums">
                  {a.unlockedOn !== null
                    ? `Liberada em ${formatShortDay(a.unlockedOn)} de ${a.unlockedOn.slice(0, 4)}`
                    : `Ainda não: ${String(a.progress.current)} de ${String(a.progress.target)}`}
                </span>
              </span>
            </li>
          )
        })}
      </ul>
      <Sentence>
        Você liberou {unlocked} de {list.length} conquistas.
      </Sentence>
    </>
  )
}
