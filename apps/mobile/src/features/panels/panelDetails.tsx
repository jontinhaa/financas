/** O detalhe de cada painel, dentro da folha: o número, a frase e a lista. */
import { useLedgerData } from '@financas/app-data/ledger/session/useLedger.ts'
import { formatBRL } from '@financas/app-data/lib/format.ts'
import {
  biggestPayment,
  achievements,
  categoryRanking,
  feesAndInterest,
  firstAndLast,
  heaviestMonths,
  ifSaved,
  installmentCommitments,
  monthlyAverages,
  monthName,
  monthOf,
  monthProjection,
  spanText,
  monthVsPrevious,
  noVariableStreak,
  records,
  resolvePeriod,
  salaryDuration,
  sameMonthLastYear,
  shortMonth,
  subscriptionChanges,
  topPlaces,
  weekendVsWeekday,
  type InsightsInput,
  type SavingHabit,
  type SeriesChange,
} from '@financas/core'
import { useMemo, useState, type ReactNode } from 'react'
import { StyleSheet, View } from 'react-native'

import { chart, color, space } from '../../theme/tokens.ts'
import { Button, CompareBar, Group, Row, Tile } from '../../ui/blocks.tsx'
import { Chip, ChipRow } from '../../ui/Chip.tsx'
import { Field } from '../../ui/Field.tsx'
import { Check, Target } from '../../ui/icons.ts'
import { BigMoney } from '../../ui/Money.tsx'
import { MoneyField } from '../../ui/MoneyField.tsx'
import { useSheet } from '../../ui/Sheet.tsx'
import { Txt } from '../../ui/Txt.tsx'
import { onDay, relativeDay } from '../ledger/days.ts'
import { Columns } from './Columns.tsx'
import type { PanelProps } from './PanelsScreen.tsx'
import { usePanelSettings } from './panelSettings.ts'
import {
  accountName,
  capital,
  categoryName,
  days,
  monthText,
  percentOf,
  times,
  periodWords,
} from './panelView.ts'

function Head({ cents, title, children }: { cents?: number; title?: string; children: ReactNode }) {
  return (
    <View style={styles.head}>
      {cents !== undefined && <BigMoney cents={cents} />}
      {title !== undefined && <Txt as="title">{title}</Txt>}
      <Txt tone="sub">{children}</Txt>
    </View>
  )
}

/** Valor de texto à direita, em toda lista daqui. */
const Value = ({ children }: { children: string }) => (
  <Txt as="bodyMedium" tabular>
    {children}
  </Txt>
)

const diffText = (cents: number, what: string) =>
  cents === 0
    ? `o mesmo que ${what}`
    : `${formatBRL(Math.abs(cents))} a ${cents > 0 ? 'mais' : 'menos'} que ${what}`

export function Projection({ input }: PanelProps) {
  const p = monthProjection(input)
  const max = Math.max(p.projectedCents, p.averageCents, 1)
  return (
    <View style={styles.sheet}>
      <Head cents={p.projectedCents}>
        {p.averageCents > 0
          ? `É perto de quanto ${monthName(p.month)} deve fechar.`
          : `É o ritmo de ${monthName(p.month)} até aqui. Com um mês inteiro, a conta melhora.`}
      </Head>
      <Group inset={16} onGlass>
        <Row title="Gasto até hoje" trailing={<Value>{formatBRL(p.spentSoFarCents)}</Value>} />
        {p.rest.scheduledCents > 0 && (
          <Row
            title="Já lançado para a frente"
            detail="Parcelas e contas marcadas"
            trailing={<Value>{`+${formatBRL(p.rest.scheduledCents)}`}</Value>}
          />
        )}
        {p.rest.openCents > 0 && (
          <Row
            title="Contas em aberto"
            detail={(input.commitments?.open ?? []).map((o) => o.label).join(', ')}
            trailing={<Value>{`+${formatBRL(p.rest.openCents)}`}</Value>}
          />
        )}
        {p.rest.rhythmCents > 0 && (
          <Row
            title="Compras do dia a dia"
            detail={
              p.averageMonths.length > 0 && p.averageCents > 0
                ? `No ritmo de ${spanText(p.averageMonths)}`
                : 'No ritmo deste mês'
            }
            trailing={<Value>{`+${formatBRL(p.rest.rhythmCents)}`}</Value>}
          />
        )}
      </Group>
      <CompareBar
        label="Gasto até hoje"
        value={formatBRL(p.spentSoFarCents)}
        share={p.spentSoFarCents / max}
        tint={color.ink}
      />
      <CompareBar
        label="Previsão"
        value={formatBRL(p.projectedCents)}
        share={p.projectedCents / max}
        tint={chart[0]}
      />
      {p.averageCents > 0 && (
        <CompareBar
          label={`Sua média, ${spanText(p.averageMonths)}`}
          value={formatBRL(p.averageCents)}
          share={p.averageCents / max}
          tint={color.trace}
        />
      )}
      <Txt as="subhead" tone="sub">
        A fatura não entra aqui: as compras dela já contaram no dia em que foram feitas.
      </Txt>
    </View>
  )
}

export function Installments({ input }: PanelProps) {
  const p = installmentCommitments(input)
  const many = new Set(p.byStatement.map((s) => s.accountId)).size > 1
  const last = p.byStatement.at(-1)
  return (
    <View style={styles.sheet}>
      <Head cents={p.totalCents}>
        {last === undefined
          ? 'Nenhuma parcela por cair.'
          : `Já tem dono nas próximas faturas. A última parcela cai em ${monthText(last.month, input.today)}.`}
      </Head>
      <Group inset={16} onGlass>
        {p.byStatement.slice(0, 18).map((s) => (
          <Row
            key={`${s.accountId}-${s.month}`}
            title={`Fatura de ${monthText(s.month, input.today)}`}
            {...(many && { detail: accountName(input, s.accountId) })}
            trailing={<Value>{formatBRL(s.cents)}</Value>}
          />
        ))}
      </Group>
    </View>
  )
}

export function Salary({ input }: PanelProps) {
  const s = salaryDuration(input)
  if (s.lastSalary === null) return null
  const fell = onDay(s.lastSalary.date, input.today)
  return (
    <View style={styles.sheet}>
      <Head title={s.days === null ? 'Ainda rendendo' : days(s.days)}>
        {`O último, de ${formatBRL(s.lastSalary.cents)}, caiu ${fell}. `}
        {s.reachedOn === null
          ? 'O gasto desde então ainda não chegou nesse valor.'
          : `O gasto alcançou esse valor ${onDay(s.reachedOn, input.today)}.`}
      </Head>
    </View>
  )
}

export function Subscriptions({ input }: PanelProps) {
  const s = subscriptionChanges(input)
  const line = (c: SeriesChange) =>
    c.fromCents === null
      ? `Começou ${onDay(c.on, input.today)}`
      : `Era ${formatBRL(c.fromCents)}, mudou ${onDay(c.on, input.today)}`
  const groups = [
    { title: 'Subiram', items: s.priceUp },
    { title: 'Novas', items: s.added },
    { title: 'Baixaram', items: s.priceDown },
  ].filter((g) => g.items.length > 0)
  return (
    <View style={styles.sheet}>
      {groups.map((g) => (
        <View key={g.title} style={styles.block}>
          <Txt as="headline">{g.title}</Txt>
          <Group inset={16} onGlass>
            {g.items.map((c) => (
              <Row
                key={c.key}
                title={c.label}
                detail={line(c)}
                trailing={<Value>{formatBRL(c.toCents)}</Value>}
              />
            ))}
          </Group>
        </View>
      ))}
    </View>
  )
}

export function Changes({ input, period }: PanelProps) {
  const ranking = categoryRanking(input, period)
  const moved = [...ranking.items]
    .filter((i) => i.diffCents !== 0)
    .sort((a, b) => Math.abs(b.diffCents) - Math.abs(a.diffCents))
    .slice(0, 8)
  return (
    <View style={styles.sheet}>
      <Head>Contra o período anterior, do mesmo tamanho.</Head>
      <Group inset={16} onGlass>
        {moved.map((i) => (
          <Row
            key={i.categoryId ?? 'nenhuma'}
            title={categoryName(input, i.categoryId)}
            detail={`${formatBRL(i.cents)} em ${times(i.count)}`}
            trailing={
              <Txt as="bodyMedium" tabular tone={i.diffCents > 0 ? 'warning' : 'ink'}>
                {i.diffCents > 0 ? '+' : '−'}
                {formatBRL(Math.abs(i.diffCents))}
              </Txt>
            }
          />
        ))}
      </Group>
    </View>
  )
}

export function VsLastMonth({ input }: PanelProps) {
  const c = monthVsPrevious(input, monthOf(input.today))
  const before = monthName(c.previousMonth)
  const until = c.untilDay === null ? '' : ` até o dia ${String(c.untilDay)}`
  const moved = [...c.categories]
    .filter((x) => x.diffCents !== 0)
    .sort((a, b) => Math.abs(b.diffCents) - Math.abs(a.diffCents))
    .slice(0, 6)
  return (
    <View style={styles.sheet}>
      <Head cents={c.totalCents}>
        {capital(diffText(c.totalCents - c.previousTotalCents, `em ${before}${until}`))}.
      </Head>
      <Group inset={16} onGlass>
        {moved.map((x) => (
          <Row
            key={x.categoryId ?? 'nenhuma'}
            title={categoryName(input, x.categoryId)}
            detail={`Era ${formatBRL(x.averageCents)}`}
            trailing={<Value>{formatBRL(x.currentCents)}</Value>}
          />
        ))}
      </Group>
    </View>
  )
}

export function LastYear({ input }: PanelProps) {
  const s = sameMonthLastYear(input, monthOf(input.today))
  const until = s.untilDay === null ? '' : ` até o dia ${String(s.untilDay)}`
  return (
    <View style={styles.sheet}>
      <Head cents={s.totalCents}>
        {capital(
          diffText(
            s.totalCents - s.lastYearTotalCents,
            `em ${monthText(s.lastYearMonth, input.today)}${until}`,
          ),
        )}
        .
      </Head>
      <Group inset={16} onGlass>
        {s.categories.slice(0, 6).map((x) => (
          <Row
            key={x.categoryId ?? 'nenhuma'}
            title={categoryName(input, x.categoryId)}
            detail={`Era ${formatBRL(x.lastYearCents)}`}
            trailing={<Value>{formatBRL(x.cents)}</Value>}
          />
        ))}
      </Group>
    </View>
  )
}

export function Months({ input, period }: PanelProps) {
  const months = heaviestMonths(input, period).filter((m) => m.cents > 0)
  const [top] = months
  if (top === undefined) return null
  return (
    <View style={styles.sheet}>
      <Head title={capital(monthText(top.month, input.today))}>
        {formatBRL(top.cents)} em gastos.
      </Head>
      {months.slice(0, 12).map((m) => (
        <CompareBar
          key={m.month}
          label={capital(monthText(m.month, input.today))}
          value={formatBRL(m.cents)}
          share={m.cents / top.cents}
          tint={m === top ? color.ink : color.trace}
        />
      ))}
    </View>
  )
}

/** A maior saída da conta, sem fatura e sem transferência entre contas da pessoa. */
export function Payment({ input, preset, period }: PanelProps) {
  const paid = biggestPayment(input, period)
  if (paid === null) return null
  return (
    <View style={styles.sheet}>
      <Head title={formatBRL(paid.cents)}>
        {`${paid.description}, ${onDay(paid.occurredOn, input.today)}. É a maior saída da conta ${periodWords(preset, input.today)}, sem contar fatura e transferência entre as suas contas.`}
      </Head>
    </View>
  )
}

export function Averages({ input }: PanelProps) {
  const m = monthlyAverages(input, 6)
  const list = (pick: (p: (typeof m.series)[number]) => number) =>
    m.series.map((p, i) => ({
      key: p.month,
      name: shortMonth(p.month, input.today),
      cents: Math.max(pick(p), 0),
      strong: i === m.series.length - 1,
    }))
  const spoken = (pick: (p: (typeof m.series)[number]) => number) =>
    m.series.map((p) => `${monthName(p.month)}: ${formatBRL(pick(p))}`).join(', ')
  return (
    <View style={styles.sheet}>
      <Head cents={m.bankEndBalanceAverageCents}>
        {`De saldo nas contas no fim do mês, em média ${m.months === 1 ? 'no último mês' : `nos últimos ${String(m.months)} meses`}.`}
      </Head>
      <Columns
        items={list((p) => p.bankEndBalanceCents)}
        label={spoken((p) => p.bankEndBalanceCents)}
      />
      <Head cents={m.creditSpendAverageCents}>No crédito por mês, em média.</Head>
      <Columns items={list((p) => p.creditSpendCents)} label={spoken((p) => p.creditSpendCents)} />
    </View>
  )
}

export function Weekend({ input, period }: PanelProps) {
  const w = weekendVsWeekday(input, period)
  const diff = w.weekendDailyAverageCents - w.weekdayDailyAverageCents
  const max = Math.max(w.weekendDailyAverageCents, w.weekdayDailyAverageCents, 1)
  const part = percentOf(Math.abs(diff), w.weekdayDailyAverageCents)
  return (
    <View style={styles.sheet}>
      <Head cents={w.weekendDailyAverageCents}>
        {`Por dia no sábado e no domingo.${part === 0 ? '' : ` É ${String(part)}% a ${diff > 0 ? 'mais' : 'menos'} que num dia útil.`}`}
      </Head>
      <CompareBar
        label="Fim de semana, por dia"
        value={formatBRL(w.weekendDailyAverageCents)}
        share={w.weekendDailyAverageCents / max}
        tint={color.ink}
      />
      <CompareBar
        label="Dia útil, por dia"
        value={formatBRL(w.weekdayDailyAverageCents)}
        share={w.weekdayDailyAverageCents / max}
        tint={color.trace}
      />
    </View>
  )
}

export function Fees({ input, period }: PanelProps) {
  const f = feesAndInterest(input, period)
  return (
    <View style={styles.sheet}>
      <Head cents={f.totalCents}>
        {f.totalCents === 0
          ? 'Nenhum juro nem tarifa no período. Continue assim.'
          : `Em ${times(f.items.length)}. Pagar a fatura inteira até o vencimento evita os juros.`}
      </Head>
      {f.byMonth.length > 0 && (
        <Group inset={16} onGlass>
          {f.byMonth.map((m) => (
            <Row
              key={m.month}
              title={capital(monthText(m.month, input.today))}
              trailing={<Value>{formatBRL(m.cents)}</Value>}
            />
          ))}
        </Group>
      )}
    </View>
  )
}

interface Subject {
  key: string
  label: string
  habit: SavingHabit
}

/** Os lugares e as categorias que mais pesaram, para escolher. */
function useSubjects(input: InsightsInput, period: PanelProps['period']): Subject[] {
  return useMemo(() => {
    const places = topPlaces(input, period)
      .slice(0, 8)
      .map((p): Subject => ({ key: p.key, label: p.label, habit: { kind: 'place', key: p.key } }))
    const categories = categoryRanking(input, period)
      .items.filter((i) => i.cents > 0)
      .slice(0, 6)
      .flatMap((i): Subject[] =>
        i.categoryId === null
          ? []
          : [
              {
                key: i.categoryId,
                label: categoryName(input, i.categoryId),
                habit: { kind: 'category', categoryId: i.categoryId },
              },
            ],
      )
    return [...categories, ...places]
  }, [input, period])
}

function Picker({
  subjects,
  value,
  onChange,
}: {
  subjects: readonly Subject[]
  value: string
  onChange: (key: string) => void
}) {
  return (
    <View style={styles.bleed}>
      <ChipRow>
        {subjects.map((s) => (
          <Chip
            key={s.key}
            title={s.label}
            selected={s.key === value}
            onPress={() => {
              onChange(s.key)
            }}
          />
        ))}
      </ChipRow>
    </View>
  )
}

export function Saved({ input, period }: PanelProps) {
  const subjects = useSubjects(input, period)
  const [key, setKey] = useState(subjects[0]?.key ?? '')
  const chosen = subjects.find((s) => s.key === key) ?? subjects[0]
  if (chosen === undefined) return null
  const r = ifSaved(input, chosen.habit, period)
  const rate = (r.yearlyRateBasisPoints / 100).toLocaleString('pt-BR')
  return (
    <View style={styles.sheet}>
      <Picker subjects={subjects} value={chosen.key} onChange={setKey} />
      <Head cents={r.wouldHaveCents}>
        {`Você teria isso hoje se, em vez de gastar em ${chosen.label}, tivesse guardado a ${rate}% ao ano.`}
      </Head>
      <Group inset={16} onGlass>
        <Row title="Gastou" trailing={<Value>{formatBRL(r.spentCents)}</Value>} />
        <Row title="Teria rendido" trailing={<Value>{formatBRL(r.earnedCents)}</Value>} />
      </Group>
    </View>
  )
}

export function Visits({ input }: PanelProps) {
  const all = useMemo(() => resolvePeriod('all', input.today, input.firstActivity), [input])
  const subjects = useSubjects(input, all)
  const [key, setKey] = useState(subjects[0]?.key ?? '')
  const chosen = subjects.find((s) => s.key === key) ?? subjects[0]
  const result = chosen === undefined ? null : firstAndLast(input, chosen.habit)
  if (chosen === undefined || result === null) {
    return <Txt tone="sub">Ainda não tem gasto no histórico.</Txt>
  }
  return (
    <View style={styles.sheet}>
      <Picker subjects={subjects} value={chosen.key} onChange={setKey} />
      <Head title={capital(times(result.count))}>
        {`Em ${chosen.label}, somando ${formatBRL(result.totalCents)}. A primeira foi ${onDay(result.firstOn, input.today)} e a última, ${onDay(result.lastOn, input.today)}.`}
      </Head>
    </View>
  )
}

export function Streak({ input }: PanelProps) {
  const s = noVariableStreak(input)
  return (
    <View style={styles.sheet}>
      <Head title={days(s.currentDays)}>
        {s.currentDays === 0
          ? 'Hoje já teve gasto fora das contas fixas. '
          : 'Seguidos só com as contas fixas, até hoje. '}
        {s.bestDays > 0 &&
          s.bestFrom !== null &&
          `O recorde é ${days(s.bestDays)}, a partir de ${relativeDay(s.bestFrom, input.today)}.`}
      </Head>
    </View>
  )
}

export function Records({ input }: PanelProps) {
  const r = records(input)
  const on = (date: string) => capital(relativeDay(date, input.today))
  const rows = [
    r.biggestDay && {
      title: 'Dia de maior gasto',
      detail: on(r.biggestDay.value.date),
      value: formatBRL(r.biggestDay.value.cents),
      recent: r.biggestDay.isRecent,
    },
    r.biggestPurchase && {
      title: 'Maior compra, fora as fixas',
      detail: r.biggestPurchase.value.description,
      value: formatBRL(r.biggestPurchase.value.cents),
      recent: r.biggestPurchase.isRecent,
    },
    r.heaviestMonth && {
      title: 'Mês mais pesado',
      detail: capital(monthText(r.heaviestMonth.value.month, input.today)),
      value: formatBRL(r.heaviestMonth.value.cents),
      recent: r.heaviestMonth.isRecent,
    },
    r.lightestMonth && {
      title: 'Mês mais leve',
      detail: capital(monthText(r.lightestMonth.value.month, input.today)),
      value: formatBRL(r.lightestMonth.value.cents),
      recent: r.lightestMonth.isRecent,
    },
    r.longestStreak && {
      title: 'Mais dias sem gasto por fora',
      detail: `A partir de ${relativeDay(r.longestStreak.value.from, input.today)}`,
      value: days(r.longestStreak.value.days),
      recent: r.longestStreak.isRecent,
    },
  ].filter((row) => row !== null)
  return (
    <View style={styles.sheet}>
      <Group inset={16} onGlass>
        {rows.map((row) => (
          <Row
            key={row.title}
            title={row.title}
            detail={`${row.recent ? 'Novo. ' : ''}${row.detail}`}
            trailing={<Value>{row.value}</Value>}
          />
        ))}
      </Group>
    </View>
  )
}

export function Achievements({ input }: PanelProps) {
  const list = achievements(input)
  return (
    <View style={styles.sheet}>
      <Group onGlass>
        {list.map((a) => (
          <Row
            key={a.id}
            leading={
              <Tile
                icon={a.unlockedOn === null ? Target : Check}
                tint={a.unlockedOn === null ? color.sub : color.income}
              />
            }
            title={a.title}
            titleLines={2}
            detail={
              a.unlockedOn === null
                ? `${String(a.progress.current)} de ${String(a.progress.target)}`
                : `Conseguiu ${onDay(a.unlockedOn, input.today)}`
            }
          />
        ))}
      </Group>
    </View>
  )
}

export function SettingsForm({ input }: { input: InsightsInput }) {
  const { close } = useSheet()
  const { categories } = useLedgerData()
  const [stored, save] = usePanelSettings()
  const { settings } = input
  const [small, setSmall] = useState(settings.smallExpenseMaxCents)
  const [rate, setRate] = useState(
    (settings.savingsYearlyRateBasisPoints / 100).toLocaleString('pt-BR'),
  )
  const [salary, setSalary] = useState<readonly string[]>(settings.salaryCategoryIds)
  const [problem, setProblem] = useState<string | null>(null)
  const incomes = categories.filter((c) => c.kind === 'income' && c.archivedAt === null)
  return (
    <View style={styles.sheet}>
      <MoneyField label="Gastinho é até" cents={small} onChange={setSmall} />
      <Field
        label="Rendimento por ano, em %"
        value={rate}
        keyboardType="decimal-pad"
        maxLength={6}
        onChangeText={(text) => {
          setProblem(null)
          setRate(text)
        }}
        {...(problem !== null && { error: problem })}
      />
      {incomes.length > 0 && (
        <View style={styles.block}>
          <Txt as="subheadMedium" tone="sub">
            O que é salário
          </Txt>
          <View style={styles.wrap}>
            {incomes.map((c) => (
              <Chip
                key={c.id}
                title={c.name}
                selected={salary.includes(c.id)}
                onPress={() => {
                  setSalary((old) =>
                    old.includes(c.id) ? old.filter((id) => id !== c.id) : [...old, c.id],
                  )
                }}
              />
            ))}
          </View>
        </View>
      )}
      <Button
        title="Salvar"
        onPress={() => {
          const percent = Number(rate.replace(',', '.'))
          if (!Number.isFinite(percent) || percent < 0 || percent > 100) {
            setProblem('Escreva uma taxa entre 0 e 100.')
            return
          }
          save({
            ...stored,
            smallExpenseMaxCents: Math.min(small, 100_000),
            savingsYearlyRateBasisPoints: Math.round(percent * 100),
            salaryCategoryIds: [...salary],
          })
          close()
        }}
      />
    </View>
  )
}

const styles = StyleSheet.create({
  sheet: { gap: 16 },
  head: { gap: 4 },
  block: { gap: 8 },
  bleed: { marginHorizontal: -space.gutter },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
})
