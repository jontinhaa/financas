/** "Sua semana": como foi, contra uma semana normal, e o que vem na próxima. */
import { useToday } from '@financas/app-data/daily/loadToday.ts'
import { useInsights } from '@financas/app-data/insights/session/useInsights.ts'
import { formatBRL } from '@financas/app-data/lib/format.ts'
import {
  addDays,
  sumCents,
  weekdayOf,
  weekReview,
  type InsightsInput,
  type UpcomingItem,
} from '@financas/core'
import { useRouter } from 'expo-router'
import { useMemo } from 'react'
import { StyleSheet, View } from 'react-native'

import { chart, color } from '../../theme/tokens.ts'
import { Button, Card, CompareBar, Section } from '../../ui/blocks.tsx'
import { BigMoney } from '../../ui/Money.tsx'
import { PushScreen } from '../../ui/PushScreen.tsx'
import { ScreenSkeleton } from '../../ui/Skeleton.tsx'
import { Txt } from '../../ui/Txt.tsx'
import { relativeDay } from '../ledger/days.ts'
import { Columns } from '../panels/Columns.tsx'
import { usePanelSettings } from '../panels/panelSettings.ts'
import { categoryName, days, weekdayName } from '../panels/panelView.ts'
import { Failure } from '../session/Failure.tsx'
import { Detail, Lead, Story, Word, type StoryPage } from '../story/Story.tsx'
import { spanText, weekSentence } from './weekText.ts'

export function WeekScreen() {
  const [settings] = usePanelSettings()
  const { result, reload } = useInsights(settings)
  if (result?.ok === true) return <Ready input={result.value} />
  return (
    <PushScreen title="Sua semana">
      {result === null ? <ScreenSkeleton /> : <Failure error={result.error} onRetry={reload} />}
    </PushScreen>
  )
}

/** As contas dos próximos sete dias, que já moram na linha do dinheiro livre. */
function useNextWeek(today: string): readonly UpcomingItem[] {
  const result = useToday(today, 0)
  return useMemo(
    () =>
      result?.ok === true && result.value.free !== null
        ? result.value.free.trail
            .flatMap((d) => d.items)
            .filter((i) => i.amountCents < 0 && i.on > today && i.on <= addDays(today, 7))
        : [],
    [result, today],
  )
}

function Ready({ input }: { input: InsightsInput }) {
  const router = useRouter()
  const next = useNextWeek(input.today)
  const week = useMemo(() => weekReview(input), [input])
  const pages: StoryPage[] = [
    {
      key: 'gasto',
      tint: chart[0],
      body: (
        <>
          <Lead>De {spanText(week.period.from, week.period.to)}, você gastou</Lead>
          <BigMoney cents={week.spentCents} as="hero" />
          <Detail>{weekSentence(week)}</Detail>
          {week.normalCents !== null && (
            <View style={styles.bars}>
              <CompareBar
                label="Esta"
                value={formatBRL(week.spentCents)}
                share={week.spentCents / Math.max(week.spentCents, week.normalCents, 1)}
                tint={color.ink}
              />
              <CompareBar
                label={week.complete ? 'Uma semana normal' : 'Normal até este dia'}
                value={formatBRL(week.normalCents)}
                share={week.normalCents / Math.max(week.spentCents, week.normalCents, 1)}
                tint={color.trace}
              />
            </View>
          )}
        </>
      ),
    },
  ]
  if (week.spentCents > 0) {
    const max = Math.max(...week.days.map((d) => d.cents))
    pages.push({
      key: 'dias',
      tint: chart[2],
      body: (
        <>
          <Lead>Sem gastar nada</Lead>
          <Word>{days(week.quietDays)}</Word>
          <Columns
            items={week.days.map((d) => ({
              key: d.date,
              name: weekdayName(weekdayOf(d.date)).slice(0, 3),
              cents: Math.max(d.cents, 0),
              strong: d.cents === max,
            }))}
            label={week.days
              .map((d) => `${weekdayName(weekdayOf(d.date))}: ${formatBRL(d.cents)}`)
              .join(', ')}
          />
        </>
      ),
    })
  }
  if (week.biggest !== null) {
    pages.push({
      key: 'maior',
      tint: chart[3],
      body: (
        <>
          <Lead>A maior compra</Lead>
          <Word>{week.biggest.description}</Word>
          <Detail>
            {formatBRL(week.biggest.cents)}, {relativeDay(week.biggest.occurredOn, input.today)}.
            {week.topCategory !== null &&
              ` O que mais pesou foi ${categoryName(input, week.topCategory.categoryId)}, com ${formatBRL(week.topCategory.cents)}.`}
          </Detail>
        </>
      ),
    })
  }
  pages.push({
    key: 'proxima',
    tint: chart[5],
    body: (
      <>
        <Lead>Nos próximos 7 dias</Lead>
        {next.length === 0 ? (
          <Word>Nada marcado</Word>
        ) : (
          <>
            <BigMoney cents={Math.abs(sumCents(next.map((i) => i.amountCents)))} as="hero" />
            <View style={styles.items}>
              {next.slice(0, 5).map((i) => (
                <View key={i.key} style={styles.line} accessible>
                  <Txt style={styles.flex} numberOfLines={1}>
                    {i.source === 'statement' ? `Fatura ${i.label}` : i.label}
                  </Txt>
                  <Txt tone="sub">{relativeDay(i.on, input.today)}</Txt>
                  <Txt as="bodyMedium" tabular>
                    {formatBRL(Math.abs(i.amountCents))}
                  </Txt>
                </View>
              ))}
            </View>
          </>
        )}
        <Button
          title="Pronto"
          onPress={() => {
            if (router.canGoBack()) router.back()
            else router.replace('/')
          }}
        />
      </>
    ),
  })
  return <Story title="Sua semana" pages={pages} />
}

/** O convite no Início, no domingo e na segunda: nos outros dias a semana ainda diz pouco. */
export function WeekCard({ today }: { today: string }) {
  const router = useRouter()
  const day = weekdayOf(today)
  if (day !== 0 && day !== 1) return null
  return (
    <Section>
      <Card
        style={styles.card}
        label="Sua semana está pronta"
        onPress={() => {
          router.push('/semana')
        }}
      >
        <Txt as="title" tone="onInk">
          Sua semana está pronta
        </Txt>
        <Txt as="subhead" tone="onInk">
          Quanto foi, contra uma semana normal, e o que vem agora
        </Txt>
      </Card>
    </Section>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  bars: { gap: 14, marginTop: 10 },
  items: { gap: 4 },
  line: { minHeight: 40, flexDirection: 'row', alignItems: 'center', gap: 12 },
  card: { backgroundColor: color.ink, gap: 2 },
})
