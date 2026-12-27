/** Cartões da seção do período escolhido (catálogo, seção "mes"). */
import {
  categoryRanking,
  categoryShare,
  fixedVsVariable,
  monthOf,
  monthProjection,
  monthVsPrevious,
  moneyThrough,
  smallExpenses,
  spanText,
} from '@financas/core'
import { lazy } from 'react'

import { formatBRL } from '@financas/app-data/lib/format.ts'
import { BarList, Figure, PanelEmpty, Sentence, Stats } from '../PanelCard.tsx'
import type { PanelContext } from '../panelTypes.ts'
import { versus } from './cardText.ts'
import {
  categoryName,
  colorsFor,
  formatMonthName,
  formatShareTenths,
  OTHER_COLOR,
  OTHERS,
  percentOf,
} from '../panelView.ts'

const DonutChart = lazy(() => import('../charts/DonutChart.tsx'))

const NO_SPENDING = 'Nenhum gasto neste período. Troque o período lá em cima para ver mais.'

function times(count: number): string {
  return count === 1 ? '1 vez' : `${String(count)} vezes`
}

export function PizzaDoMes({ ctx }: { ctx: PanelContext }) {
  const share = categoryShare(ctx.input, ctx.period)
  if (share.totalCents <= 0) return <PanelEmpty reason={NO_SPENDING} />
  const colors = colorsFor(
    ctx.colors,
    share.slices.map((s) => s.categoryId),
  )
  const slices = share.slices.map((s, i) => ({
    key: s.categoryId ?? 'sem-categoria',
    name: categoryName(ctx.input, s.categoryId),
    cents: s.cents,
    shareTenths: s.shareTenths,
    color: colors[i] ?? OTHER_COLOR,
  }))
  if (share.other !== null) {
    slices.push({
      key: 'outras',
      name: OTHERS,
      cents: share.other.cents,
      shareTenths: share.other.shareTenths,
      color: OTHER_COLOR,
    })
  }
  const top = slices[0]
  return (
    <>
      <Figure value={formatBRL(share.totalCents)} caption="em gastos no período" />
      <div className="flex flex-col items-center gap-5 sm:flex-row sm:items-center">
        <DonutChart slices={slices} />
        <ul aria-label="Categorias" className="flex w-full flex-col gap-2">
          {slices.map((s) => (
            <li key={s.key} className="flex items-baseline justify-between gap-3 text-sm">
              <span className="flex min-w-0 items-center gap-2">
                <span
                  aria-hidden
                  className="size-2.5 shrink-0 rounded-full"
                  style={{ background: s.color }}
                />
                <span className="truncate">{s.name}</span>
              </span>
              <span className="shrink-0 tabular-nums">
                <span className="text-muted-foreground">{formatShareTenths(s.shareTenths)}</span>{' '}
                {formatBRL(s.cents)}
              </span>
            </li>
          ))}
        </ul>
      </div>
      {top !== undefined && (
        <Sentence>
          {top.name} levou {formatShareTenths(top.shareTenths)} dos {formatBRL(share.totalCents)}{' '}
          gastos no período.
        </Sentence>
      )}
    </>
  )
}

export function RankingCategorias({ ctx }: { ctx: PanelContext }) {
  const ranking = categoryRanking(ctx.input, ctx.period)
  const items = ranking.items.filter((i) => i.cents > 0).slice(0, 8)
  const top = items[0]
  if (top === undefined) return <PanelEmpty reason={NO_SPENDING} />
  const colors = colorsFor(
    ctx.colors,
    items.map((i) => i.categoryId),
  )
  return (
    <>
      <Figure
        value={formatBRL(top.cents)}
        caption={`${categoryName(ctx.input, top.categoryId)}, a que mais pesou`}
      />
      <BarList
        label="Categorias da que mais pesou para a que menos pesou"
        items={items.map((item, i) => ({
          key: item.categoryId ?? 'sem-categoria',
          label: categoryName(ctx.input, item.categoryId),
          value: formatBRL(item.cents),
          fraction: item.cents / top.cents,
          color: colors[i] ?? OTHER_COLOR,
          note: `${times(item.count)}, ${versus(item.diffCents, 'no período anterior')}`,
        }))}
      />
      <Sentence>
        {categoryName(ctx.input, top.categoryId)} ficou em primeiro, com {formatBRL(top.cents)} em{' '}
        {times(top.count)}. O total do período foi {formatBRL(ranking.totalCents)}.
      </Sentence>
    </>
  )
}

export function QuantoPassou({ ctx }: { ctx: PanelContext }) {
  const flow = moneyThrough(ctx.input, ctx.period)
  if (flow.inCents === 0 && flow.outCents === 0) {
    return <PanelEmpty reason="Nada entrou nem saiu neste período." />
  }
  const left = flow.netCents >= 0
  return (
    <>
      <Figure
        value={formatBRL(Math.abs(flow.netCents))}
        caption={left ? 'sobraram no período' : 'faltaram no período'}
      />
      <Stats
        items={[
          { label: 'Entrou', value: formatBRL(flow.inCents), tone: 'income' },
          { label: 'Saiu', value: formatBRL(flow.outCents), tone: 'expense' },
        ]}
      />
      <Sentence>
        Entrou {formatBRL(flow.inCents)} e saiu {formatBRL(flow.outCents)}:{' '}
        {left ? 'sobrou' : 'faltou'} {formatBRL(Math.abs(flow.netCents))}.
      </Sentence>
    </>
  )
}

export function ProjecaoDoMes({ ctx }: { ctx: PanelContext }) {
  const p = monthProjection(ctx.input)
  if (p.spentSoFarCents === 0 && p.projectedCents === 0) {
    return <PanelEmpty reason="Nenhum gasto neste mês ainda. A previsão aparece no primeiro." />
  }
  const max = Math.max(p.projectedCents, p.averageCents, 1)
  return (
    <>
      <Figure value={formatBRL(p.projectedCents)} caption="previsão de gasto no fim do mês" />
      <BarList
        label="Previsão do mês"
        items={[
          {
            key: 'ate-hoje',
            label: 'Gasto até hoje',
            value: formatBRL(p.spentSoFarCents),
            fraction: p.spentSoFarCents / max,
            color: 'var(--chart-1)',
          },
          {
            key: 'previsao',
            label: 'Previsão',
            value: formatBRL(p.projectedCents),
            fraction: p.projectedCents / max,
            color: 'var(--chart-6)',
          },
          ...(p.averageCents > 0
            ? [
                {
                  key: 'media',
                  label: `Média de ${spanText(p.averageMonths)}`,
                  value: formatBRL(p.averageCents),
                  fraction: p.averageCents / max,
                  color: OTHER_COLOR,
                },
              ]
            : []),
        ]}
      />
      <Sentence>
        {`${formatMonthName(p.month)} deve fechar perto de ${formatBRL(p.projectedCents)}: ${[
          `${formatBRL(p.spentSoFarCents)} já gastos`,
          ...(p.rest.scheduledCents > 0
            ? [`${formatBRL(p.rest.scheduledCents)} já lançados para a frente`]
            : []),
          ...(p.rest.openCents > 0 ? [`${formatBRL(p.rest.openCents)} de contas em aberto`] : []),
          ...(p.rest.rhythmCents > 0
            ? [
                `${formatBRL(p.rest.rhythmCents)} de compras do dia a dia, no ritmo ${p.averageCents > 0 ? `de ${spanText(p.averageMonths)}` : 'deste mês'}`,
              ]
            : []),
        ].join(' + ')}.`}
      </Sentence>
    </>
  )
}

export function FixosXVariaveis({ ctx }: { ctx: PanelContext }) {
  const f = fixedVsVariable(ctx.input, ctx.period)
  const total = f.fixedCents + f.variableCents
  if (total <= 0) return <PanelEmpty reason={NO_SPENDING} />
  const fixedPct = percentOf(f.fixedCents, total)
  const items = f.fixedItems.slice(0, 5)
  return (
    <>
      <Figure value={`${String(fixedPct)}%`} caption="do gasto foi fixo" />
      <div aria-hidden className="flex h-2.5 w-full gap-0.5 overflow-hidden rounded-full">
        {f.fixedCents > 0 && (
          <div style={{ flexGrow: f.fixedCents, background: 'var(--chart-1)' }} />
        )}
        {f.variableCents > 0 && (
          <div style={{ flexGrow: f.variableCents, background: 'var(--chart-other)' }} />
        )}
      </div>
      <Stats
        items={[
          { label: 'Fixos', value: formatBRL(f.fixedCents) },
          { label: 'Variáveis', value: formatBRL(f.variableCents) },
        ]}
      />
      {items.length > 0 && (
        <ul aria-label="Maiores fixos" className="flex flex-col gap-1.5 text-sm">
          {items.map((item) => (
            <li key={item.key} className="flex justify-between gap-3">
              <span className="truncate">{item.label}</span>
              <span className="shrink-0 tabular-nums">{formatBRL(item.cents)}</span>
            </li>
          ))}
        </ul>
      )}
      <Sentence>
        Fixos (contas que voltam e assinaturas) foram {formatBRL(f.fixedCents)}, {fixedPct}% do
        total. Variáveis, {formatBRL(f.variableCents)}.
      </Sentence>
    </>
  )
}

export function Gastinhos({ ctx }: { ctx: PanelContext }) {
  const s = smallExpenses(ctx.input, ctx.period)
  const limit = formatBRL(ctx.input.settings.smallExpenseMaxCents)
  if (s.count === 0) {
    return (
      <PanelEmpty reason={`Nenhum gasto de até ${limit} no período. O limite muda nos ajustes.`} />
    )
  }
  const top = s.topPlaces[0]
  const max = top?.totalCents ?? 1
  return (
    <>
      <Figure
        value={String(s.count)}
        caption={`gastos de até ${limit}, somando ${formatBRL(s.totalCents)}`}
      />
      <BarList
        label="Onde mais teve gastinho"
        items={s.topPlaces.map((p) => ({
          key: p.key,
          label: p.label,
          value: formatBRL(p.totalCents),
          fraction: p.totalCents / max,
          note: times(p.count),
        }))}
      />
      <Sentence>
        Foram {s.count} gastos de até {limit}, somando {formatBRL(s.totalCents)}.
        {top !== undefined && ` Onde mais: ${top.label}, ${times(top.count)}.`}
      </Sentence>
    </>
  )
}

export function ComparacaoMesPassado({ ctx }: { ctx: PanelContext }) {
  const c = monthVsPrevious(ctx.input, monthOf(ctx.input.today))
  if (c.totalCents === 0 && c.previousTotalCents === 0) {
    return <PanelEmpty reason="Sem gasto neste mês nem no anterior para comparar." />
  }
  const changes = [...c.categories]
    .filter((cat) => cat.diffCents !== 0)
    .sort((a, b) => Math.abs(b.diffCents) - Math.abs(a.diffCents))
    .slice(0, 5)
  const max = Math.max(...changes.map((cat) => Math.abs(cat.diffCents)), 1)
  const previous = formatMonthName(c.previousMonth)
  const stretch = c.untilDay === null ? 'inteiro' : `até o dia ${String(c.untilDay)}`
  const diff = c.totalCents - c.previousTotalCents
  return (
    <>
      <Figure
        value={formatBRL(c.totalCents)}
        caption={`até hoje, contra ${formatBRL(c.previousTotalCents)} em ${previous} ${stretch}`}
      />
      {changes.length > 0 && (
        <BarList
          label={`Categorias que mais mudaram desde ${previous}`}
          items={changes.map((cat) => ({
            key: cat.categoryId ?? 'sem-categoria',
            label: categoryName(ctx.input, cat.categoryId),
            value: `${formatBRL(Math.abs(cat.diffCents))} a ${cat.diffCents > 0 ? 'mais' : 'menos'}`,
            fraction: Math.abs(cat.diffCents) / max,
            color: ctx.colors.get(cat.categoryId) ?? OTHER_COLOR,
            note: `${formatBRL(cat.currentCents)} agora, ${formatBRL(cat.averageCents)} em ${previous}`,
          }))}
        />
      )}
      <Sentence>
        Até hoje você gastou {formatBRL(c.totalCents)}, {versus(diff, `em ${previous} ${stretch}`)}{' '}
        ({formatBRL(c.previousTotalCents)}).
      </Sentence>
    </>
  )
}
