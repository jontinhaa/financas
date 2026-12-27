/** A retrospectiva do ano: o core monta as telas, aqui cada uma ganha a sua cara. */
import { useInsights } from '@financas/app-data/insights/session/useInsights.ts'
import { formatBRL, formatDay } from '@financas/app-data/lib/format.ts'
import {
  heaviestMonths,
  monthName,
  wrapped,
  type InsightsInput,
  type Period,
  type RecordKind,
  type WrappedScreen as Screen,
} from '@financas/core'
import { useMemo, useRef, useState, type ComponentRef } from 'react'
import { ScrollView, StyleSheet, View } from 'react-native'

import { chart, color, radius, space } from '../../theme/tokens.ts'
import { Button, Empty, Section } from '../../ui/blocks.tsx'
import { ChartPie } from '../../ui/icons.ts'
import { BigMoney } from '../../ui/Money.tsx'
import { PushScreen } from '../../ui/PushScreen.tsx'
import { ScreenSkeleton } from '../../ui/Skeleton.tsx'
import { SwitchRow } from '../../ui/SwitchRow.tsx'
import { Txt } from '../../ui/Txt.tsx'
import { Wordmark } from '../../ui/Wordmark.tsx'
import { prefs } from '../../lib/deviceStorage.ts'
import { Columns } from '../panels/Columns.tsx'
import { usePanelSettings } from '../panels/panelSettings.ts'
import { capital, days, periodOf, weekdayName } from '../panels/panelView.ts'
import { Failure } from '../session/Failure.tsx'
import { shareView } from '../story/shareImage.ts'
import { Detail, Lead, Story, Word, type StoryPage } from '../story/Story.tsx'
import { shortDay } from '../ledger/days.ts'

const TINTS: Record<Screen['id'], string> = {
  'retro-total': chart[0],
  'retro-meses': chart[1],
  'retro-dia-perigoso': chart[4],
  'retro-lugar': chart[2],
  'retro-maior-compra': chart[3],
  'retro-resumo': chart[5],
  'retro-recorde': chart[3],
}

const RECORDS: Record<RecordKind, string> = {
  'biggest-day': 'seu dia de maior gasto',
  'biggest-purchase': 'sua maior compra',
  'heaviest-month': 'seu mês mais pesado',
  'lightest-month': 'seu mês mais leve',
  'longest-streak': 'seus dias seguidos sem gasto por fora',
}

/** O recorde aparece uma vez: a chave é só o tipo e o dia, sem valor nem lugar. */
const SEEN = 'recorde-visto'

export function WrappedScreen() {
  const [settings] = usePanelSettings()
  const { result, reload } = useInsights(settings)
  if (result?.ok === true) return <Ready input={result.value} />
  return (
    <PushScreen title="Retrospectiva">
      {result === null ? <ScreenSkeleton /> : <Failure error={result.error} onRetry={reload} />}
    </PushScreen>
  )
}

function Ready({ input }: { input: InsightsInput }) {
  const year = input.today.slice(0, 4)
  const [seen] = useState(() => prefs.get(SEEN))
  const pages = useMemo(() => {
    const period = periodOf('year', input)
    return wrapped(input, period).screens.flatMap((screen): StoryPage[] => {
      if (screen.id === 'retro-recorde') {
        const key = `${screen.record}:${screen.achievedOn}`
        if (key === seen) return []
        prefs.set(SEEN, key)
      }
      return [
        {
          key: screen.id,
          tint: TINTS[screen.id],
          body: <Body screen={screen} input={input} period={period} />,
        },
      ]
    })
  }, [input, seen])
  if (pages.length === 0) {
    return (
      <PushScreen title="Retrospectiva">
        <Section first>
          <Empty
            icon={ChartPie}
            title={`Ainda não tem gasto em ${year}`}
            text="Quando tiver, o ano aparece aqui."
          />
        </Section>
      </PushScreen>
    )
  }
  return <Story title={`Retrospectiva ${year}`} pages={pages} />
}

function Body({ screen, input, period }: { screen: Screen; input: InsightsInput; period: Period }) {
  switch (screen.id) {
    case 'retro-total':
      return (
        <>
          <Lead>No total, você gastou</Lead>
          <BigMoney cents={screen.totalCents} as="hero" />
          <Detail>
            Em {days(screen.days)}. Dá {formatBRL(screen.dailyAverageCents)} por dia.
          </Detail>
        </>
      )
    case 'retro-meses':
      return <Months screen={screen} input={input} period={period} />
    case 'retro-dia-perigoso':
      return (
        <>
          <Lead>O dia em que você mais gasta é</Lead>
          <Word>{capital(weekdayName(screen.weekday))}</Word>
          <Detail>São {formatBRL(screen.dailyAverageCents)} em média.</Detail>
        </>
      )
    case 'retro-lugar':
      return <Place screen={screen} />
    case 'retro-maior-compra':
      return (
        <>
          <Lead>A maior compra de cada mês</Lead>
          <Detail>Sem as contas fixas, como o aluguel.</Detail>
          <ScrollView style={styles.list} showsVerticalScrollIndicator={false}>
            {screen.byMonth.map(({ month, purchase }) => (
              <View key={month} style={styles.line} accessible>
                <Txt as="subhead" tone="sub" style={styles.month}>
                  {capital(monthName(month)).slice(0, 3)}
                </Txt>
                <Txt style={styles.flex} numberOfLines={1}>
                  {purchase.description}
                </Txt>
                <Txt as="bodyMedium" tabular>
                  {formatBRL(purchase.cents)}
                </Txt>
              </View>
            ))}
          </ScrollView>
        </>
      )
    case 'retro-resumo':
      return <Summary screen={screen} period={period} />
    case 'retro-recorde':
      return (
        <>
          <Lead>Recorde novo: {RECORDS[screen.record]}</Lead>
          {screen.cents !== null && <BigMoney cents={screen.cents} as="hero" />}
          <Detail>Foi em {formatDay(screen.achievedOn)}.</Detail>
        </>
      )
  }
}

function Months({
  screen,
  input,
  period,
}: {
  screen: Extract<Screen, { id: 'retro-meses' }>
  input: InsightsInput
  period: Period
}) {
  const months = heaviestMonths(input, period).sort((a, b) => a.month.localeCompare(b.month))
  return (
    <>
      <Lead>O mês mais pesado foi</Lead>
      <Word>{capital(monthName(screen.heaviest.month))}</Word>
      <Detail>
        Com {formatBRL(screen.heaviest.cents)}. O mais leve foi {monthName(screen.lightest.month)},
        com {formatBRL(screen.lightest.cents)}.
      </Detail>
      <Columns
        items={months.map((m) => ({
          key: m.month,
          name: monthName(m.month)
            .slice(0, months.length > 8 ? 1 : 3)
            .toUpperCase(),
          cents: m.cents,
          strong: m.month === screen.heaviest.month,
        }))}
        label={months.map((m) => `${monthName(m.month)}: ${formatBRL(m.cents)}`).join(', ')}
      />
    </>
  )
}

function Place({ screen: { place } }: { screen: Extract<Screen, { id: 'retro-lugar' }> }) {
  const [shown, setShown] = useState(false)
  return (
    <>
      <Lead>Fora as contas fixas, o lugar onde você mais gastou foi</Lead>
      {shown ? (
        <>
          <Word>{place.label}</Word>
          <Detail>
            {place.count === 1 ? '1 compra' : `${String(place.count)} compras`}, somando{' '}
            {formatBRL(place.totalCents)}.
          </Detail>
        </>
      ) : (
        <View style={styles.reveal}>
          <Button
            title="Mostrar"
            onPress={() => {
              setShown(true)
            }}
          />
        </View>
      )}
    </>
  )
}

function Summary({
  screen,
  period,
}: {
  screen: Extract<Screen, { id: 'retro-resumo' }>
  period: Period
}) {
  const card = useRef<ComponentRef<typeof View>>(null)
  const [state, setState] = useState<'idle' | 'busy' | 'failed'>('idle')
  const [amounts, setAmounts] = useState(false)
  const rows = [
    screen.heaviestMonth !== null && {
      label: 'Mês mais pesado',
      value: capital(monthName(screen.heaviestMonth)),
    },
    screen.topWeekday !== null && {
      label: 'Dia de mais gasto',
      value: capital(weekdayName(screen.topWeekday)),
    },
    screen.topPlaceLabel !== null && { label: 'Onde mais gastou', value: screen.topPlaceLabel },
    amounts &&
      screen.biggestPurchaseCents !== null && {
        label: 'Maior compra, fora as fixas',
        value: formatBRL(screen.biggestPurchaseCents),
      },
  ].filter((row) => row !== false)
  return (
    <>
      <View ref={card} collapsable={false} style={styles.card}>
        <Wordmark />
        <View>
          <Txt as="subhead" tone="sub">
            {shortDay(period.from)} a {shortDay(period.to)}
          </Txt>
          {amounts ? (
            <BigMoney cents={screen.totalCents} as="heroSmall" />
          ) : (
            <Txt as="heroSmall">Meu {period.from.slice(0, 4)}</Txt>
          )}
        </View>
        {rows.map((row) => (
          <View key={row.label} style={styles.line} accessible>
            <Txt as="subhead" tone="sub" style={styles.flex}>
              {row.label}
            </Txt>
            <Txt as="bodyMedium" numberOfLines={1} style={styles.value}>
              {row.value}
            </Txt>
          </View>
        ))}
      </View>
      <SwitchRow title="Mostrar os valores" value={amounts} onChange={setAmounts} />
      <Button
        title={state === 'busy' ? 'Preparando a imagem' : 'Mandar como imagem'}
        disabled={state === 'busy'}
        onPress={() => {
          setState('busy')
          void shareView(card, `fin4n-retrospectiva-${period.from}-a-${period.to}`).then((ok) => {
            setState(ok ? 'idle' : 'failed')
          })
        }}
      />
      <Txt as="footnote" tone="sub" accessibilityLiveRegion="polite">
        {state === 'failed'
          ? 'Não consegui gerar a imagem neste aparelho.'
          : amounts
            ? 'A imagem mostra seus valores. Só sai daqui para onde você escolher.'
            : 'Vai sem nenhum valor. Só sai daqui para onde você escolher.'}
      </Txt>
    </>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  list: { flexGrow: 0, maxHeight: '72%' },
  line: { minHeight: 38, flexDirection: 'row', alignItems: 'center', gap: 12 },
  month: { width: 40 },
  reveal: { alignSelf: 'flex-start', minWidth: 160, marginTop: 8 },
  value: { flexShrink: 1 },
  card: {
    backgroundColor: color.card,
    borderRadius: radius.card,
    padding: space.gutter + 4,
    gap: 8,
  },
})
