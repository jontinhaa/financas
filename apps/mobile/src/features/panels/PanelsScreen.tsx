/** Para onde vai o dinheiro. O que mais muda o dia vem aberto; o resto, uma linha com o número. */
import { useInsights } from '@financas/app-data/insights/session/useInsights.ts'
import { useLedgerGateway } from '@financas/app-data/ledger/session/useLedger.ts'
import { LEDGER_ERROR_MESSAGES } from '@financas/app-data/ledger/domain/errors.ts'
import { formatBRL } from '@financas/app-data/lib/format.ts'
import {
  biggestPurchase,
  categoryShare,
  fixedVsVariable,
  heatCalendar,
  moneyThrough,
  monthName,
  monthOf,
  smallExpenses,
  topPlaces,
  weekdaySpend,
  type InsightsInput,
  type LocalDate,
  type Period,
} from '@financas/core'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useCallback, useMemo, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import Animated, { FadeIn } from 'react-native-reanimated'

import { chart, color, motion, space } from '../../theme/tokens.ts'
import { Card, Empty, Group, Row, Section } from '../../ui/blocks.tsx'
import { haptic } from '../../ui/haptics.ts'
import { ChartPie, ChevronRight } from '../../ui/icons.ts'
import { BigMoney } from '../../ui/Money.tsx'
import { Spot } from '../../ui/shell.tsx'
import { Press } from '../../ui/Press.tsx'
import { Segmented } from '../../ui/Segmented.tsx'
import { useSheet } from '../../ui/Sheet.tsx'
import { Skeleton } from '../../ui/Skeleton.tsx'
import { TabScreen } from '../../ui/shell.tsx'
import { StrokeArt } from '../../ui/StrokeArt.tsx'
import { useToast } from '../../ui/Toast.tsx'
import { Txt } from '../../ui/Txt.tsx'
import { useLargeText } from '../../ui/useLargeText.ts'
import { onDay, relativeDay } from '../ledger/days.ts'
import { TransactionDetail } from '../ledger/TransactionDetail.tsx'
import { Failure } from '../session/Failure.tsx'
import { ReviewLinks } from './ReviewLinks.tsx'
import { Columns } from './Columns.tsx'
import { HeatMonth } from './HeatMonth.tsx'
import { MorePanels } from './MorePanels.tsx'
import { usePanelSettings } from './panelSettings.ts'
import {
  capital,
  categoryName,
  categoryTints,
  percentOf,
  PERIODS,
  periodOf,
  periodWords,
  shareText,
  times,
  WEEK_ORDER,
  weekdayName,
  type PanelPeriod,
} from './panelView.ts'
import { Ring } from './Ring.tsx'

export function PanelsScreen() {
  const { painel } = useLocalSearchParams<{ painel?: string }>()
  const router = useRouter()
  // Mostrou, esquece: pedir o mesmo painel de novo tem de funcionar.
  const shown = useCallback(() => {
    router.setParams({ painel: undefined })
  }, [router])
  const [preset, setPreset] = useState<PanelPeriod>('month')
  const [settings] = usePanelSettings()
  const { result, reload } = useInsights(settings)
  return (
    <TabScreen title="Painéis">
      <View style={styles.gutter}>
        <Segmented options={PERIODS} value={preset} onChange={setPreset} label="Período" />
      </View>
      {result === null && (
        <View style={styles.loading}>
          <Skeleton height={110} round={26} />
          <Skeleton height={420} round={26} />
        </View>
      )}
      {result?.ok === false && (
        <View style={styles.top}>
          <Failure error={result.error} onRetry={reload} />
        </View>
      )}
      {result?.ok === true && (
        <Panels input={result.value} preset={preset} ask={painel ?? null} onShown={shown} />
      )}
    </TabScreen>
  )
}

export interface PanelProps {
  input: InsightsInput
  preset: PanelPeriod
  period: Period
}

function Panels({
  input,
  preset,
  ask,
  onShown,
}: {
  input: InsightsInput
  preset: PanelPeriod
  ask: string | null
  onShown: () => void
}) {
  const period = useMemo(() => periodOf(preset, input), [preset, input])
  const props = { input, preset, period }
  const spot = (...ids: string[]) => ({ asked: ask !== null && ids.includes(ask), onShown })
  return (
    <>
      <Spot {...spot('quanto-passou')}>
        <Flow {...props} />
      </Spot>
      <Spot {...spot('pizza-do-mes')}>
        <WhereItWent key={preset} {...props} />
      </Spot>
      <Spot {...spot('gastinhos', 'compra-mais-cara')}>
        <Pair {...props} />
      </Spot>
      <ReviewLinks today={input.today} />
      <Spot {...spot('dia-da-semana')}>
        <Weekdays {...props} />
      </Spot>
      <Spot {...spot('calendario-de-calor')}>
        <Heat input={input} />
      </Spot>
      <Spot {...spot('fixos-x-variaveis')}>
        <Fixed {...props} />
      </Spot>
      <Spot {...spot('lugares')}>
        <Places {...props} />
      </Spot>
      <WrappedCard today={input.today} />
      <MorePanels {...props} ask={ask} onShown={onShown} />
    </>
  )
}

function Flow({ input, preset, period }: PanelProps) {
  const flow = moneyThrough(input, period)
  const short = flow.netCents < 0
  return (
    <Section>
      <Card style={styles.tight}>
        <Txt as="subheadMedium" tone="sub">
          {`${short ? 'Faltou' : 'Sobrou'} ${periodWords(preset, input.today)}, até agora`}
        </Txt>
        <BigMoney cents={Math.abs(flow.netCents)} />
        <Txt as="footnote" tone="sub">
          Entraram {formatBRL(flow.inCents)} e saíram {formatBRL(flow.outCents)}.
        </Txt>
      </Card>
    </Section>
  )
}

const NONE = 'nenhuma'
const OTHERS = 'outras'

function WhereItWent({ input, preset, period }: PanelProps) {
  const router = useRouter()
  const [picked, setPicked] = useState<string | null>(null)
  const share = useMemo(() => categoryShare(input, period), [input, period])
  const slices = useMemo(() => {
    const tints = categoryTints(
      input,
      share.slices.map((s) => s.categoryId),
    )
    const own = share.slices.map((s, i) => ({
      key: s.categoryId ?? NONE,
      name: categoryName(input, s.categoryId),
      cents: s.cents,
      part: shareText(s),
      tint: tints[i] ?? color.trace,
    }))
    return share.other === null
      ? own
      : [
          ...own,
          {
            key: OTHERS,
            name: 'Outras',
            cents: share.other.cents,
            part: shareText(share.other),
            tint: color.trace,
          },
        ]
  }, [input, share])
  const words = periodWords(preset, input.today)
  if (share.totalCents <= 0) {
    return (
      <Section title="Para onde foi">
        <Empty
          icon={ChartPie}
          title={`Nenhum gasto ${words}`}
          text="Troque o período lá em cima."
        />
      </Section>
    )
  }
  const chosen = slices.find((s) => s.key === picked)
  return (
    <Section title="Para onde foi">
      <Card>
        <View style={styles.ring}>
          <Ring slices={slices} selected={picked}>
            <Txt as="footnote" tone="sub" numberOfLines={1}>
              {chosen?.name ?? 'Total'}
            </Txt>
            <Txt as="title" tabular numberOfLines={1} adjustsFontSizeToFit>
              {formatBRL(chosen?.cents ?? share.totalCents)}
            </Txt>
            {chosen !== undefined && (
              <Txt as="footnote" tone="sub">
                {chosen.part} do total
              </Txt>
            )}
          </Ring>
        </View>
        <View>
          {slices.map((slice) => (
            <Press
              key={slice.key}
              scaleTo={1}
              style={styles.slice}
              accessibilityState={{ selected: slice.key === picked }}
              accessibilityLabel={`${slice.name}, ${slice.part}, ${formatBRL(slice.cents)}`}
              onPress={() => {
                haptic.tick()
                setPicked(slice.key === picked ? null : slice.key)
              }}
            >
              <View style={[styles.dot, { backgroundColor: slice.tint }]} />
              <Txt
                as={slice.key === picked ? 'headline' : 'body'}
                style={styles.flex}
                numberOfLines={1}
              >
                {slice.name}
              </Txt>
              <Txt as="subhead" tone="sub" tabular>
                {slice.part}
              </Txt>
              <Txt as="bodyMedium" tabular>
                {formatBRL(slice.cents)}
              </Txt>
            </Press>
          ))}
        </View>
        {chosen !== undefined && chosen.key !== OTHERS && (
          <Animated.View entering={FadeIn.duration(motion.quick)}>
            <Press
              scaleTo={1}
              style={styles.open}
              onPress={() => {
                router.push({
                  pathname: '/busca',
                  params: { categoria: chosen.key, periodo: preset },
                })
              }}
            >
              <Txt as="subheadMedium" tone="link">
                Ver os lançamentos de {chosen.name}
              </Txt>
              <ChevronRight size={16} color={color.link} strokeWidth={2.4} />
            </Press>
          </Animated.View>
        )}
      </Card>
    </Section>
  )
}

/** Abre o lançamento de verdade a partir do id que o painel achou. */
export function useOpenTransaction() {
  const sheet = useSheet()
  const gateway = useLedgerGateway()
  const toast = useToast()
  return (id: string) => {
    void gateway.getTransaction(id).then((found) => {
      if (!found.ok) {
        toast({ tone: 'problem', text: LEDGER_ERROR_MESSAGES[found.error] })
        return
      }
      sheet.open({
        title: found.value.amountCents > 0 ? 'Receita' : 'Gasto',
        body: <TransactionDetail transaction={found.value} />,
      })
    })
  }
}

function Pair({ input, period }: PanelProps) {
  const large = useLargeText()
  const openTransaction = useOpenTransaction()
  const small = smallExpenses(input, period)
  const biggest = biggestPurchase(input, period)
  if (small.count === 0 && biggest === null) return null
  return (
    <View style={[styles.pair, large && styles.stacked]}>
      <Card style={styles.half}>
        <Txt as="subheadMedium" tone="sub">
          Gastinhos
        </Txt>
        <Txt as="number" tabular numberOfLines={1} adjustsFontSizeToFit>
          {formatBRL(small.totalCents)}
        </Txt>
        <Txt as="footnote" tone="sub">
          {small.count === 1 ? '1 compra' : `${String(small.count)} compras`} de até{' '}
          {formatBRL(input.settings.smallExpenseMaxCents)}
        </Txt>
      </Card>
      {biggest !== null && (
        <Card
          style={styles.half}
          label={`Compra mais cara, sem contar as contas fixas: ${formatBRL(biggest.cents)}, ${biggest.description}`}
          onPress={() => {
            openTransaction(biggest.transactionId)
          }}
        >
          <Txt as="subheadMedium" tone="sub">
            Mais cara, fora as fixas
          </Txt>
          <Txt as="number" tabular numberOfLines={1} adjustsFontSizeToFit>
            {formatBRL(biggest.cents)}
          </Txt>
          <Txt as="footnote" tone="sub" numberOfLines={2}>
            {biggest.description}
          </Txt>
        </Card>
      )}
    </View>
  )
}

function Weekdays({ input, preset, period }: PanelProps) {
  const week = useMemo(() => weekdaySpend(input, period), [input, period])
  const top = week.days.find((d) => d.weekday === week.top)
  // Numa semana só, "o dia que mais pesa" é só o dia da compra maior.
  if (preset === 'week' || top === undefined) return null
  const name = weekdayName(top.weekday)
  return (
    <Section title="Dia da semana">
      <Card>
        <View style={styles.tight}>
          <Txt as="statement">
            {capital(name)} é o dia que mais pesa: {formatBRL(top.averageCents)} em média.
          </Txt>
        </View>
        <Columns
          label={WEEK_ORDER.map((d) => {
            const day = week.days.find((x) => x.weekday === d)
            return `${weekdayName(d)}: ${formatBRL(day?.averageCents ?? 0)}`
          }).join(', ')}
          items={WEEK_ORDER.map((d) => ({
            key: String(d),
            name: weekdayName(d).slice(0, 3),
            cents: week.days.find((x) => x.weekday === d)?.averageCents ?? 0,
            strong: d === week.top,
          }))}
        />
      </Card>
    </Section>
  )
}

/** Sempre o mês de agora: é o único período em que um calendário se lê inteiro no celular. */
function Heat({ input }: { input: InsightsInput }) {
  const month = useMemo(() => heatCalendar(input, periodOf('month', input)), [input])
  const [date, setDate] = useState<LocalDate | null>(null)
  if (month.maxDay === null) return null
  const shown = date ?? month.maxDay.date
  const cents = month.days.find((d) => d.date === shown)?.cents ?? 0
  const quiet = month.days.filter((d) => d.cents === 0).length
  return (
    <Section title={`${capital(monthName(monthOf(input.today)))}, dia a dia`}>
      <Card>
        <View style={styles.tight} accessibilityLiveRegion="polite">
          <Txt as="subheadMedium" tone="sub">
            {capital(relativeDay(shown, input.today))}
            {shown === month.maxDay.date && ', o dia mais pesado'}
          </Txt>
          <BigMoney cents={cents} />
        </View>
        <HeatMonth data={month} selected={shown} onSelect={setDate} />
        <Txt as="footnote" tone="sub">
          {quiet === 0
            ? 'Todo dia teve algum gasto.'
            : `${quiet === 1 ? '1 dia' : `${String(quiet)} dias`} sem gastar nada.`}
        </Txt>
      </Card>
    </Section>
  )
}

function Fixed({ input, period }: PanelProps) {
  const split = useMemo(() => fixedVsVariable(input, period), [input, period])
  const total = split.fixedCents + split.variableCents
  if (total <= 0 || split.fixedCents <= 0) return null
  const part = percentOf(split.fixedCents, total)
  return (
    <Section title="Fixo e variável">
      <Card>
        <Txt as="statement">{part}% do gasto já vem marcado.</Txt>
        <View style={styles.split} importantForAccessibility="no-hide-descendants">
          <View style={[styles.part, { flexGrow: split.fixedCents, backgroundColor: color.ink }]} />
          <View
            style={[styles.part, { flexGrow: split.variableCents, backgroundColor: chart[0] }]}
          />
        </View>
        <View style={styles.legend}>
          <Txt as="footnote" tone="sub">
            Fixo {formatBRL(split.fixedCents)}
          </Txt>
          <Txt as="footnote" tone="sub">
            Variável {formatBRL(split.variableCents)}
          </Txt>
        </View>
        {split.fixedItems.length > 0 && (
          <View style={styles.items}>
            {split.fixedItems.slice(0, 4).map((item) => (
              <View key={item.key} style={styles.item} accessible>
                <Txt as="subhead" style={styles.flex} numberOfLines={1}>
                  {item.label}
                </Txt>
                <Txt as="subhead" tabular>
                  {formatBRL(item.cents)}
                </Txt>
              </View>
            ))}
          </View>
        )}
      </Card>
    </Section>
  )
}

function Places({ input, period }: PanelProps) {
  const places = useMemo(() => topPlaces(input, period), [input, period])
  const byMoney = [...places].sort((a, b) => b.totalCents - a.totalCents).slice(0, 5)
  if (byMoney.length === 0) return null
  return (
    <Section title="Lugares">
      <Group inset={16}>
        {byMoney.map((place) => (
          <Row
            key={place.key}
            title={place.label}
            detail={`${times(place.count)}, a última ${onDay(place.lastOn, input.today)}`}
            trailing={
              <Txt as="bodyMedium" tabular>
                {formatBRL(place.totalCents)}
              </Txt>
            }
          />
        ))}
      </Group>
    </Section>
  )
}

function WrappedCard({ today }: { today: LocalDate }) {
  const router = useRouter()
  const year = today.slice(0, 4)
  return (
    <Section>
      <Card
        style={styles.promo}
        label={`Sua retrospectiva de ${year}. O ano em poucas telas.`}
        onPress={() => {
          router.push('/retrospectiva')
        }}
      >
        <View style={styles.flex}>
          <Txt as="title" tone="onInk">
            Sua retrospectiva de {year}
          </Txt>
          <Txt as="subhead" tone="onInk">
            O ano em poucas telas
          </Txt>
        </View>
        <StrokeArt name="mark" progress={1} width={130} tint="#000000" />
      </Card>
    </Section>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  gutter: { paddingHorizontal: space.gutter },
  loading: { paddingHorizontal: space.gutter, marginTop: 22, gap: 14 },
  top: { marginTop: 22 },
  tight: { gap: 2 },
  ring: { paddingVertical: 10 },
  slice: { minHeight: space.touch, flexDirection: 'row', alignItems: 'center', gap: 12 },
  dot: { width: 12, height: 12, borderRadius: 6 },
  open: { minHeight: space.touch, flexDirection: 'row', alignItems: 'center', gap: 4 },
  pair: {
    flexDirection: 'row',
    gap: space.gap,
    paddingHorizontal: space.gutter,
    marginTop: space.gap,
  },
  stacked: { flexDirection: 'column' },
  half: { flexGrow: 1, flexBasis: 0, gap: 3 },
  split: { flexDirection: 'row', gap: 3, height: 18, marginTop: 4 },
  part: { borderRadius: 9, flexBasis: 0, minWidth: 10 },
  legend: { flexDirection: 'row', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 },
  items: { gap: 8, marginTop: 6 },
  item: { flexDirection: 'row', gap: 16 },
  promo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: color.ink,
    paddingVertical: 22,
  },
})
