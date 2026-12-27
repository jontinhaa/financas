/** Cartões de saldos (catálogo, seção "saldos"). */
import {
  bankBalances,
  categoryRanking,
  creditPosition,
  ifSaved,
  installmentCommitments,
  monthlyAverages,
  salaryDuration,
  topPlaces,
  type SavingHabit,
} from '@financas/core'
import { lazy, useId, useState } from 'react'

import { NativeSelect } from '../../../../components/ui/select.tsx'
import { Label } from '../../../../components/ui/label.tsx'
import { formatBRL, formatShortDay } from '@financas/app-data/lib/format.ts'
import { cn } from '../../../../lib/utils.ts'
import { BarList, Figure, PanelEmpty, Sentence, Stats } from '../PanelCard.tsx'
import type { PanelContext } from '../panelTypes.ts'
import { AVERAGE_MONTHS } from './cardText.ts'
import {
  accountName,
  categoryName,
  formatMonthName,
  formatRate,
  formatShortMonth,
  percentOf,
} from '../panelView.ts'

const MonthBars = lazy(() => import('../charts/MonthBars.tsx'))

function days(count: number): string {
  return count === 1 ? '1 dia' : `${String(count)} dias`
}

export function SaldoBancos({ ctx }: { ctx: PanelContext }) {
  const b = bankBalances(ctx.input)
  if (b.accounts.length === 0) {
    return <PanelEmpty reason="Nenhuma conta de banco cadastrada. Cadastre em Contas." />
  }
  const max = Math.max(...b.accounts.map((a) => Math.abs(a.balanceCents)), 1)
  return (
    <>
      <Figure value={formatBRL(b.totalCents)} caption="somando as contas" />
      <BarList
        label="Saldo de cada conta"
        items={b.accounts.map((a) => ({
          key: a.accountId,
          label: accountName(ctx.input, a.accountId),
          value: formatBRL(a.balanceCents),
          fraction: Math.abs(a.balanceCents) / max,
        }))}
      />
      <Sentence>
        Somando {b.accounts.length === 1 ? '1 conta' : `${String(b.accounts.length)} contas`}, você
        tem {formatBRL(b.totalCents)} hoje.
      </Sentence>
    </>
  )
}

export function Credito({ ctx }: { ctx: PanelContext }) {
  const c = creditPosition(ctx.input)
  if (c.cards.length === 0) {
    return <PanelEmpty reason="Nenhum cartão de crédito cadastrado." />
  }
  return (
    <>
      <Figure value={formatBRL(c.totalOpenCents)} caption="nas faturas abertas" />
      <ul aria-label="Cartões" className="flex flex-col gap-4">
        {c.cards.map((card) => {
          const used =
            card.limitCents === null ? null : percentOf(card.usedLimitCents, card.limitCents)
          return (
            <li key={card.accountId} className="flex flex-col gap-1.5 text-sm">
              <div className="flex items-baseline justify-between gap-3">
                <span className="truncate font-medium">
                  {accountName(ctx.input, card.accountId)}
                </span>
                <span className="shrink-0 tabular-nums">{formatBRL(card.openStatementCents)}</span>
              </div>
              {card.limitCents !== null && used !== null && (
                <div aria-hidden className="h-1.5 w-full rounded-full bg-muted">
                  <div
                    className={cn('h-full rounded-full', used >= 80 ? 'bg-warning' : '')}
                    style={{
                      width: `${String(Math.min(used, 100))}%`,
                      ...(used >= 80 ? {} : { background: 'var(--chart-1)' }),
                    }}
                  />
                </div>
              )}
              <span className="text-xs text-muted-foreground">
                {card.limitCents === null
                  ? `Limite não informado. ${formatBRL(card.usedLimitCents)} preso.`
                  : `${String(used)}% do limite usado: ${formatBRL(card.usedLimitCents)} de ${formatBRL(card.limitCents)}.`}{' '}
                Fecha em {formatShortDay(card.closesOn)}, vence em {formatShortDay(card.dueOn)}.
              </span>
            </li>
          )
        })}
      </ul>
      <Sentence>
        As faturas abertas somam {formatBRL(c.totalOpenCents)} em{' '}
        {c.cards.length === 1 ? '1 cartão' : `${String(c.cards.length)} cartões`}.
      </Sentence>
    </>
  )
}

export function MediasMensais({ ctx }: { ctx: PanelContext }) {
  const m = monthlyAverages(ctx.input, AVERAGE_MONTHS)
  if (m.months === 0) {
    return <PanelEmpty reason="Ainda não tem um mês fechado. A média aparece no mês que vem." />
  }
  const balance = m.series.map((p) => ({
    key: p.month,
    label: formatShortMonth(p.month),
    title: formatMonthName(p.month),
    cents: p.bankEndBalanceCents,
  }))
  const credit = m.series.map((p) => ({
    key: p.month,
    label: formatShortMonth(p.month),
    title: formatMonthName(p.month),
    cents: p.creditSpendCents,
  }))
  return (
    <>
      <div className="grid gap-6 md:grid-cols-2">
        <div className="flex flex-col gap-3">
          <Figure
            value={formatBRL(m.bankEndBalanceAverageCents)}
            caption="de saldo nos bancos no fim do mês, em média"
          />
          <MonthBars bars={balance} />
        </div>
        <div className="flex flex-col gap-3">
          <Figure
            value={formatBRL(m.creditSpendAverageCents)}
            caption="gastos no crédito por mês, em média"
          />
          <MonthBars bars={credit} />
        </div>
      </div>
      <ul className="sr-only" aria-label="Mês a mês">
        {m.series.map((p) => (
          <li key={p.month}>
            {formatMonthName(p.month)}: {formatBRL(p.bankEndBalanceCents)} nos bancos no fim do mês,{' '}
            {formatBRL(p.creditSpendCents)} no crédito
          </li>
        ))}
      </ul>
      <Sentence>
        Nos últimos {m.months === 1 ? 'mês fechado' : `${String(m.months)} meses fechados`}, você
        terminou o mês com {formatBRL(m.bankEndBalanceAverageCents)} nos bancos e gastou{' '}
        {formatBRL(m.creditSpendAverageCents)} no crédito, em média.
      </Sentence>
    </>
  )
}

export function ParcelasComprometidas({ ctx }: { ctx: PanelContext }) {
  const p = installmentCommitments(ctx.input)
  if (p.totalCents === 0) {
    return <PanelEmpty reason="Nenhuma parcela por cair nas próximas faturas." />
  }
  const max = Math.max(...p.byStatement.map((s) => s.cents), 1)
  const multiCard = new Set(p.byStatement.map((s) => s.accountId)).size > 1
  return (
    <>
      <Figure value={formatBRL(p.totalCents)} caption="já presos em parcelas" />
      <BarList
        label="Parcelas por fatura"
        items={p.byStatement.slice(0, 12).map((s) => ({
          key: `${s.accountId}-${s.month}`,
          label: multiCard
            ? `${accountName(ctx.input, s.accountId)}, ${formatMonthName(s.month)}`
            : `Fatura de ${formatMonthName(s.month)}`,
          value: formatBRL(s.cents),
          fraction: s.cents / max,
        }))}
      />
      <Sentence>
        Há {formatBRL(p.totalCents)} em parcelas para cair em{' '}
        {p.byStatement.length === 1 ? '1 fatura' : `${String(p.byStatement.length)} faturas`}.
      </Sentence>
    </>
  )
}

export function SalarioDura({ ctx }: { ctx: PanelContext }) {
  const s = salaryDuration(ctx.input)
  if (s.lastSalary === null) {
    return (
      <PanelEmpty reason='Nenhum lançamento na categoria do salário. Escolha outras em "Ajustes dos painéis".' />
    )
  }
  const reached = s.reachedOn !== null && s.days !== null
  return (
    <>
      <Figure
        value={reached ? days(s.days ?? 0) : 'Ainda rendendo'}
        caption={
          reached ? 'até o gasto alcançar o salário' : 'o gasto ainda não alcançou o salário'
        }
      />
      <Sentence>
        O último salário, de {formatBRL(s.lastSalary.cents)}, caiu em{' '}
        {formatShortDay(s.lastSalary.date)}.{' '}
        {reached && s.reachedOn !== null
          ? `O gasto desde então alcançou esse valor em ${formatShortDay(s.reachedOn)}.`
          : 'O gasto desde então ainda não chegou nesse valor.'}
      </Sentence>
    </>
  )
}

/** As opções do "se tivesse guardado": lugares e categorias que mais pesaram. */
function habitOptions(ctx: PanelContext) {
  const places = topPlaces(ctx.input, ctx.period)
    .slice(0, 6)
    .map((p) => ({
      value: `lugar:${p.key}`,
      label: p.label,
      habit: { kind: 'place', key: p.key } as const,
    }))
  const categories = categoryRanking(ctx.input, ctx.period)
    .items.filter((i) => i.categoryId !== null && i.cents > 0)
    .slice(0, 6)
    .map((i) => ({
      value: `categoria:${i.categoryId ?? ''}`,
      label: categoryName(ctx.input, i.categoryId),
      habit: { kind: 'category', categoryId: i.categoryId ?? '' } as const,
    }))
  return { places, categories }
}

export function SeTivesseGuardado({ ctx }: { ctx: PanelContext }) {
  const id = useId()
  const { places, categories } = habitOptions(ctx)
  const all: { value: string; label: string; habit: SavingHabit }[] = [...places, ...categories]
  const [picked, setPicked] = useState<string | null>(null)
  const chosen = all.find((o) => o.value === picked) ?? all[0]
  if (chosen === undefined) {
    return (
      <PanelEmpty reason="Nenhum gasto neste período para simular. Troque o período lá em cima." />
    )
  }
  const r = ifSaved(ctx.input, chosen.habit, ctx.period)
  const rate = formatRate(r.yearlyRateBasisPoints)
  return (
    <>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={id}>Se eu tivesse guardado o que gastei em</Label>
        <NativeSelect
          id={id}
          value={chosen.value}
          onChange={(e) => {
            setPicked(e.target.value)
          }}
        >
          {places.length > 0 && (
            <optgroup label="Lugares">
              {places.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </optgroup>
          )}
          {categories.length > 0 && (
            <optgroup label="Categorias">
              {categories.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </optgroup>
          )}
        </NativeSelect>
      </div>
      <Figure value={formatBRL(r.wouldHaveCents)} caption={`hoje, a ${rate} ao ano`} />
      <Stats
        items={[
          { label: 'Gastou', value: formatBRL(r.spentCents) },
          { label: 'Teria rendido', value: formatBRL(r.earnedCents) },
        ]}
      />
      <Sentence>
        Você gastou {formatBRL(r.spentCents)} em {chosen.label}. Guardado a {rate} ao ano, hoje
        seria {formatBRL(r.wouldHaveCents)}. A taxa muda nos ajustes.
      </Sentence>
    </>
  )
}
