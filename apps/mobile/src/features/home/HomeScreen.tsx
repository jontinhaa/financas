import {
  isCardAccount,
  statementInput,
  useCardEntries,
} from '@financas/app-data/card/session/useCardEntries.ts'
import type { Dashboard } from '@financas/app-data/dashboard/domain/buildDashboard.ts'
import { useMonthDashboard } from '@financas/app-data/dashboard/session/useMonthDashboard.ts'
import {
  useBalances,
  useLedgerData,
  useLedgerGateway,
} from '@financas/app-data/ledger/session/useLedger.ts'
import { formatBRL } from '@financas/app-data/lib/format.ts'
import { useLoad } from '@financas/app-data/lib/useLoad.ts'
import {
  currentMonth,
  currentStatement,
  monthName,
  monthOutlook,
  sumCents,
  toLocalDate,
  type LocalDate,
  type MonthOutlook,
} from '@financas/core'
import { useRouter } from 'expo-router'
import { useCallback, useMemo, useState } from 'react'
import { StyleSheet, View } from 'react-native'

import { color, space } from '../../theme/tokens.ts'
import { Card, CompareBar, Empty, Group, Row, Section, Tile } from '../../ui/blocks.tsx'
import { CreditCard, Landmark, List, TrendingDown, TrendingUp } from '../../ui/icons.ts'
import { BigMoney } from '../../ui/Money.tsx'
import { TabScreen, useCompactTitle } from '../../ui/shell.tsx'
import { ScreenSkeleton } from '../../ui/Skeleton.tsx'
import { Txt } from '../../ui/Txt.tsx'
import { useLargeText } from '../../ui/useLargeText.ts'
import { splitSavings } from '../accounts/splitSavings.ts'
import { lookOf } from '../ledger/categoryLook.ts'
import { onDay } from '../ledger/days.ts'
import { TransactionRow } from '../ledger/TransactionRow.tsx'
import { NextPlan } from '../plans/PlansScreen.tsx'
import { Failure } from '../session/Failure.tsx'
import { SyncNote } from '../sync/SyncNote.tsx'
import { MoneyNow, Next, StepCard, TrailCard, useTodayView } from '../today/TodaySection.tsx'
import { UpdateCard } from '../update/UpdateScreen.tsx'
import { WeekCard } from '../week/WeekScreen.tsx'
import { News } from './News.tsx'
import { PaceAxis } from './PaceAxis.tsx'
import { PaceChart } from './PaceChart.tsx'
import { Shortcuts } from './Shortcuts.tsx'
import { paceSentence } from './texts.ts'

const RECENT = 3

export function HomeScreen() {
  const [version, setVersion] = useState(0)
  const { reload } = useLedgerData()
  const month = currentMonth(new Date())
  const state = useMonthDashboard(month, version)

  return (
    <TabScreen title={null}>
      <SyncNote />
      <UpdateCard />
      {state.status === 'loading' && <ScreenSkeleton />}
      {state.status === 'error' && (
        <Failure
          error={state.error}
          onRetry={() => {
            reload()
            setVersion((v) => v + 1)
          }}
        />
      )}
      {state.status === 'ready' && (
        <Content dashboard={state.dashboard} today={state.today} month={monthName(month)} />
      )}
    </TabScreen>
  )
}

function Content({
  dashboard,
  today,
  month,
}: {
  dashboard: Dashboard
  today: LocalDate
  month: string
}) {
  const outlook = useMemo(() => monthOutlook(dashboard.pace), [dashboard.pace])
  const view = useTodayView(today)
  const ready = view === 'none' ? null : view
  const free = ready?.value.free ?? null
  // Enquanto a pessoa lê o resto, o número do mês fica no topo.
  useCompactTitle(`Gasto em ${month}`, formatBRL(outlook.spentCents))
  return (
    <>
      <Hero dashboard={dashboard} outlook={outlook} month={month} />
      {/* Sem rolar: quanto saiu, quanto cabe por dia, quanto há e o que venceu. */}
      <MoneyNow view={view} today={today} />
      {ready?.urgent === true && <StepCard view={ready} today={today} />}
      <Shortcuts />
      <News />
      <WeekCard today={today} />
      {ready?.urgent === false && <StepCard view={ready} today={today} />}
      {free !== null && <TrailCard free={free} today={today} />}
      {free !== null && ready !== null && <Next free={free} step={ready.step} today={today} />}
      <NextPlan />
      <Ahead
        dashboard={dashboard}
        outlook={outlook}
        month={month}
        saved={(ready?.value.savedCents ?? 0) > 0}
      />
      <Changes dashboard={dashboard} month={month} day={outlook.day} />
      <Money />
      <Recent today={today} />
    </>
  )
}

function Hero({
  dashboard,
  outlook,
  month,
}: {
  dashboard: Dashboard
  outlook: MonthOutlook
  month: string
}) {
  const [day, setDay] = useState<number | null>(null)
  const point = day === null ? undefined : dashboard.pace[day - 1]
  const spent = point?.currentCents ?? outlook.spentCents
  const diff =
    point?.currentCents == null || point.averageCents === null
      ? outlook.diffCents
      : sumCents([point.currentCents, -point.averageCents])
  const sentence = paceSentence(diff, day)
  const past = day !== null && day < outlook.day
  return (
    <View>
      <View style={styles.gutter}>
        <Txt as="subhead" tone="sub">
          {past ? `Gasto até ${String(day)} de ${month}` : `Gasto em ${month}`}
        </Txt>
        <BigMoney cents={spent} as="hero" />
        <Txt style={styles.sentence}>{sentence}</Txt>
      </View>
      <PaceChart
        pace={dashboard.pace}
        onSelect={setDay}
        label={`Gasto em ${month} até o dia ${String(outlook.day)}: ${formatBRL(outlook.spentCents)}. ${paceSentence(outlook.diffCents, null)}`}
      />
      <PaceAxis
        days={dashboard.pace.length}
        day={day ?? outlook.day}
        isToday={day === null || day === outlook.day}
        average={dashboard.historyMonths > 0}
        projection={outlook.projectedCents !== null && outlook.day < dashboard.pace.length}
      />
    </View>
  )
}

/** Para onde o mês vai: em quanto fecha o gasto e quanto fica nas contas. */
function Ahead({
  dashboard,
  outlook,
  month,
  saved,
}: {
  dashboard: Dashboard
  outlook: MonthOutlook
  month: string
  /** Tem poupança: esta soma leva tudo, e o "para usar" do topo não. */
  saved: boolean
}) {
  const { forecast } = dashboard
  const large = useLargeText()
  const router = useRouter()
  const ask = () => {
    router.push({ pathname: '/financin', params: { q: 'Qual a previsão do mês?' } })
  }
  if (outlook.projectedCents === null && forecast === null) return null
  // A diferença para a média já está na frase do topo; aqui, o que falta sair.
  const rest =
    outlook.projectedCents === null ? 0 : sumCents([outlook.projectedCents, -outlook.spentCents])
  return (
    <Section>
      <View style={[styles.pair, large && styles.pile]}>
        {outlook.projectedCents !== null && (
          <Card style={large ? styles.tight : styles.half}>
            <Txt as="subheadMedium" tone="sub" style={styles.twoLines}>
              {capitalize(month)} deve fechar em
            </Txt>
            <BigMoney cents={outlook.projectedCents} />
            <Txt as="footnote" tone="sub">
              {rest > 0 ? `Ainda devem sair ${formatBRL(rest)}` : 'Nada mais previsto'}
            </Txt>
          </Card>
        )}
        {forecast !== null && (
          <Card
            style={large ? styles.tight : styles.half}
            label={`Nas contas, no fim do mês: ${formatBRL(forecast.forecastCents)}. Hoje são ${formatBRL(forecast.cashBalanceCents)}${saved ? ', com o guardado' : ''}. Ver a conta.`}
            onPress={ask}
          >
            <Txt as="subheadMedium" tone="sub" style={styles.twoLines}>
              Nas contas, no fim do mês
            </Txt>
            <BigMoney cents={forecast.forecastCents} />
            <Txt as="footnote" tone="sub">
              Hoje são {formatBRL(forecast.cashBalanceCents)}
              {saved && ', com o guardado'}
            </Txt>
          </Card>
        )}
      </View>
    </Section>
  )
}

/** Diferença menor que isto é troco, não mudança. */
const CHANGE_MIN_CENTS = 1500

function Changes({ dashboard, month, day }: { dashboard: Dashboard; month: string; day: number }) {
  const router = useRouter()
  const { categories } = useLedgerData()
  const real = dashboard.changes.filter((c) => Math.abs(c.item.diffCents) >= CHANGE_MIN_CENTS)
  const up = real.find((c) => c.item.diffCents > 0)
  const down = real.findLast((c) => c.item.diffCents < 0)
  const shown = [up, down].filter((c) => c !== undefined)
  if (shown.length === 0) return null
  return (
    <Section title="O que mudou" detail={`Até o dia ${String(day)}, contra a sua média`}>
      <View style={styles.stack}>
        {shown.map(({ item, name }) => {
          const look = lookOf(categories.find((c) => c.id === item.categoryId) ?? null)
          const more = item.diffCents > 0
          const Trend = more ? TrendingUp : TrendingDown
          const top = Math.max(item.currentCents, item.averageCents, 1)
          return (
            <Card
              key={name}
              label={`${name}: ${formatBRL(Math.abs(item.diffCents))} ${more ? 'a mais' : 'a menos'} que o normal. Ver os lançamentos.`}
              onPress={() => {
                router.push({
                  pathname: '/busca',
                  params: { categoria: item.categoryId ?? 'nenhuma', periodo: 'month' },
                })
              }}
            >
              <View style={styles.trend}>
                <Trend size={20} color={more ? color.warning : color.income} />
                <Txt as="headline" style={styles.trendText}>
                  {name}
                </Txt>
              </View>
              <Txt as="statement" style={styles.say}>
                {formatBRL(Math.abs(item.diffCents))} {more ? 'a mais' : 'a menos'} que o normal
              </Txt>
              <CompareBar
                label={capitalize(month)}
                value={formatBRL(item.currentCents)}
                share={item.currentCents / top}
                tint={look.tint}
              />
              <CompareBar
                label="Sua média"
                value={formatBRL(item.averageCents)}
                share={item.averageCents / top}
                tint={color.trace}
              />
            </Card>
          )
        })}
      </View>
    </Section>
  )
}

function Money() {
  const router = useRouter()
  const { accounts } = useLedgerData()
  const balances = useBalances()
  const cash = accounts.filter((a) => a.archivedAt === null && a.kind !== 'credit_card')
  const cards = accounts.filter((a) => a.archivedAt === null).filter(isCardAccount)
  const entries = useCardEntries(cards)
  const today = toLocalDate(new Date())
  const open = () => {
    router.push('/contas')
  }
  if (balances.status !== 'ready' || cash.length === 0) return null
  const { spendCents, savedCents } = splitSavings(cash, balances.byAccount)
  return (
    <Section title="Contas" onPress={open}>
      <Group>
        <Row
          leading={<Tile icon={Landmark} tint="#338ced" />}
          title={savedCents === 0 ? 'Saldo de hoje' : 'Para usar'}
          detail={
            savedCents !== 0
              ? `E ${formatBRL(savedCents)} guardados`
              : cash.length === 1
                ? 'Uma conta'
                : `${String(cash.length)} contas, fora o cartão`
          }
          trailing={
            <Txt as="bodyMedium" tabular>
              {formatBRL(spendCents)}
            </Txt>
          }
          onPress={open}
        />
        {cards.map((card) => {
          if (entries.result?.ok !== true) return null
          const statement = currentStatement(statementInput(card, entries.result.value, today))
          return (
            <Row
              key={card.id}
              leading={<Tile icon={CreditCard} tint={color.sub} />}
              title={card.name}
              detail={
                statement.remainingCents === 0
                  ? 'Nada a pagar'
                  : `Fatura vence ${onDay(statement.dueOn, today)}`
              }
              trailing={
                <Txt as="bodyMedium" tabular>
                  {formatBRL(statement.remainingCents)}
                </Txt>
              }
              onPress={() => {
                router.push(`/conta/${card.id}`)
              }}
            />
          )
        })}
      </Group>
    </Section>
  )
}

function Recent({ today }: { today: LocalDate }) {
  const router = useRouter()
  const gateway = useLedgerGateway()
  const load = useCallback(() => gateway.listRecentTransactions(RECENT, today), [gateway, today])
  const { result } = useLoad('recentes', load)
  if (result?.ok !== true) return null
  return (
    <Section
      title="Últimos lançamentos"
      onPress={() => {
        router.navigate('/lancamentos')
      }}
    >
      {result.value.length === 0 ? (
        <Empty
          icon={List}
          title="Nada lançado ainda"
          text="Seu primeiro gasto aparece aqui assim que você lançar."
        />
      ) : (
        <Group>
          {result.value.map((t) => (
            <TransactionRow key={t.id} transaction={t} showDay />
          ))}
        </Group>
      )}
    </Section>
  )
}

const capitalize = (text: string) => text.charAt(0).toLocaleUpperCase('pt-BR') + text.slice(1)

const styles = StyleSheet.create({
  gutter: { paddingHorizontal: space.gutter },
  sentence: { minHeight: 24, marginTop: 4 },
  pair: { flexDirection: 'row', gap: space.gap },
  pile: { flexDirection: 'column' },
  half: { flex: 1, gap: 2 },
  tight: { gap: 2 },
  twoLines: { minHeight: 40 },
  flush: { padding: 0 },
  cap: { padding: 16, paddingBottom: 8, gap: 2 },
  stack: { gap: space.gap },
  trend: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  trendText: { flex: 1 },
  say: { marginTop: 6, marginBottom: 2 },
})
