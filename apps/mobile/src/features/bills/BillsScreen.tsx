/** Contas a pagar: quanto falta sair, em que dias, e o que já foi. */
import type { BillQuestion } from '@financas/app-data/bills/session/loadBills.ts'
import { useBillsMonth, type BillsMonth } from '@financas/app-data/bills/session/useBillsMonth.ts'
import { useLedgerGateway } from '@financas/app-data/ledger/session/useLedger.ts'
import { formatBRL, formatSignedBRL } from '@financas/app-data/lib/format.ts'
import {
  confirmSeries,
  ignoreSeries,
  undoSeriesDecision,
  type SeriesItem,
} from '@financas/app-data/recurring/session/recurringData.ts'
import {
  currentMonth,
  dayIn,
  lastDayOf,
  monthName,
  toLocalDate,
  type BillDue,
  type LocalDate,
  type UpcomingItem,
  type YearMonth,
} from '@financas/core'
import { useRouter } from 'expo-router'
import { useMemo, useState } from 'react'
import { StyleSheet, View } from 'react-native'

import { color, motion, space } from '../../theme/tokens.ts'
import { Button, Card, DateTile, Empty, Group, Row, Section } from '../../ui/blocks.tsx'
import { haptic } from '../../ui/haptics.ts'
import { Calendar, CircleCheck } from '../../ui/icons.ts'
import { BigMoney } from '../../ui/Money.tsx'
import { MonthSwitch } from '../../ui/MonthSwitch.tsx'
import { Press } from '../../ui/Press.tsx'
import { PushScreen } from '../../ui/PushScreen.tsx'
import { useSheet } from '../../ui/Sheet.tsx'
import { ScreenSkeleton } from '../../ui/Skeleton.tsx'
import { Txt } from '../../ui/Txt.tsx'
import { dayLabel, onDay, relativeDay } from '../ledger/days.ts'
import { Failure } from '../session/Failure.tsx'
import { BillDetail } from './BillDetail.tsx'
import { BillForm, billFromSeries } from './BillForm.tsx'
import { dueRow } from './billText.ts'
import { useBillActions } from './useBillActions.ts'
import Animated, { FadeIn } from 'react-native-reanimated'

export function BillsScreen() {
  const [month, setMonth] = useState<YearMonth>(() => currentMonth(new Date()))
  const today = toLocalDate(new Date())
  const { result, reload } = useBillsMonth(month, today)
  return (
    <PushScreen title="Contas a pagar">
      <MonthSwitch month={month} onChange={setMonth} future />
      {result === null && <ScreenSkeleton />}
      {result?.ok === false && <Failure error={result.error} onRetry={reload} />}
      {result?.ok === true && <Ready key={month} data={result.value} today={today} />}
    </PushScreen>
  )
}

/** Uma linha do mês, seja conta cadastrada ou algo que o app já sabia. */
type Line = { on: LocalDate; key: string } & (
  { kind: 'bill'; due: BillDue } | { kind: 'other'; item: UpcomingItem }
)

function linesOf(data: BillsMonth): Line[] {
  const lines: Line[] = [
    ...data.dues.map((due): Line => ({
      kind: 'bill',
      due,
      on: due.dueOn,
      key: `${due.bill.id}:${due.dueOn}`,
    })),
    ...data.others.map((item): Line => ({ kind: 'other', item, on: item.on, key: item.key })),
  ]
  return lines.sort((a, b) => a.on.localeCompare(b.on))
}

function Ready({ data, today }: { data: BillsMonth; today: LocalDate }) {
  const sheet = useSheet()
  const [day, setDay] = useState<LocalDate | null>(null)
  const lines = useMemo(() => linesOf(data), [data])
  const found = useMemo(() => [...data.toReview, ...data.fixed], [data])
  const late = lines.filter((l) => l.kind === 'bill' && l.due.state === 'late')
  const open = lines.filter((l) => l.kind === 'other' || l.due.state === 'due')
  const settled = lines.filter(
    (l) => l.kind === 'bill' && (l.due.state === 'paid' || l.due.state === 'skipped'),
  )
  const chosen = day === null ? [] : lines.filter((l) => l.on === day)
  const add = () => {
    sheet.open({ title: 'Nova conta', body: <BillForm found={found} /> })
  }
  return (
    <>
      <Section>
        <Card>
          <View>
            <Txt as="subheadMedium" tone="sub">
              Falta sair em {monthName(data.month)}
            </Txt>
            <BigMoney cents={data.openCents} />
            {data.paidCents > 0 && (
              <Txt as="footnote" tone="sub">
                Já saíram {formatBRL(data.paidCents)} em contas.
              </Txt>
            )}
          </View>
          <MonthGrid
            month={data.month}
            lines={lines}
            today={today}
            selected={day}
            onSelect={setDay}
          />
          {day !== null && (
            <Animated.View entering={FadeIn.duration(motion.quick)}>
              <Txt as="subheadMedium" tone="sub">
                {dayLabel(day, today)}
              </Txt>
              {chosen.length === 0 && <Txt style={styles.empty}>Nenhuma conta neste dia.</Txt>}
              <View style={styles.bleed}>
                {chosen.map((line) => (
                  <LineRow key={line.key} line={line} today={today} />
                ))}
              </View>
            </Animated.View>
          )}
        </Card>
      </Section>
      <Questions items={data.questions} />
      {late.length > 0 && <Lines title="Atrasadas" lines={late} today={today} />}
      {open.length > 0 && <Lines title="A pagar" lines={open} today={today} />}
      {lines.length === 0 && (
        <Section>
          <Empty
            icon={Calendar}
            title={`Nenhuma conta em ${monthName(data.month)}`}
            text="Cadastre a primeira e eu lembro do dia, conto no seu livre por dia e reconheço o pagamento."
          />
        </Section>
      )}
      {data.available ? (
        <Section>
          <Button
            title="Nova conta"
            kind={data.toReview.length > 0 ? 'quiet' : 'primary'}
            onPress={add}
          />
        </Section>
      ) : (
        <Section>
          <Txt as="subhead" tone="sub">
            Cadastrar conta com vencimento começa a funcionar quando o servidor for atualizado. Até
            lá, mostro as faturas e o que se repete nos seus lançamentos.
          </Txt>
        </Section>
      )}
      <Found items={data.toReview} canSave={data.available} />
      {data.available && data.fixed.length > 0 && <Fixed items={data.fixed} />}
      <Yearly data={data} today={today} />
      {settled.length > 0 && <Lines title="Resolvidas" lines={settled} today={today} />}
    </>
  )
}

function Lines({
  title,
  lines,
  today,
}: {
  title: string
  lines: readonly Line[]
  today: LocalDate
}) {
  return (
    <Section title={title}>
      <Group>
        {lines.map((line) => (
          <LineRow key={line.key} line={line} today={today} />
        ))}
      </Group>
    </Section>
  )
}

const monthShort = new Intl.DateTimeFormat('pt-BR', { month: 'short', timeZone: 'UTC' })

function LineRow({ line, today }: { line: Line; today: LocalDate }) {
  const sheet = useSheet()
  const router = useRouter()
  const at = new Date(`${line.on}T00:00:00Z`)
  const tile = (
    <DateTile day={String(at.getUTCDate())} month={monthShort.format(at).replace('.', '')} />
  )
  if (line.kind === 'bill') {
    const { due } = line
    const closed = due.state === 'paid' || due.state === 'skipped'
    return (
      <Row
        leading={tile}
        title={due.bill.name}
        detail={dueRow(due, today)}
        detailLines={2}
        trailing={
          due.state === 'skipped' ? null : (
            <View style={styles.amount}>
              {closed && <CircleCheck size={16} color={color.income} strokeWidth={2.2} />}
              <Txt
                as="bodyMedium"
                tabular
                tone={due.state === 'late' ? 'warning' : closed ? 'sub' : 'ink'}
              >
                {formatBRL(due.amountCents)}
              </Txt>
            </View>
          )
        }
        onPress={() => {
          sheet.open({ title: due.bill.name, body: <BillDetail due={due} today={today} /> })
        }}
      />
    )
  }
  const { item } = line
  const [cardId] = item.key.split(':')
  const statement = item.source === 'statement'
  return (
    <Row
      leading={tile}
      title={statement ? `Fatura ${item.label}` : item.label}
      detail={
        statement
          ? item.estimated
            ? 'Fatura ainda aberta'
            : 'Fatura fechada'
          : item.source === 'scheduled'
            ? 'Já marcado nos lançamentos'
            : 'Costuma cair neste dia'
      }
      trailing={
        <Txt as="bodyMedium" tabular>
          {formatBRL(-item.amountCents)}
        </Txt>
      }
      label={`${relativeDay(item.on, today)}, ${item.label}, ${formatSignedBRL(item.amountCents)}`}
      {...(statement &&
        cardId !== undefined && {
          onPress: () => {
            router.push(`/conta/${cardId}`)
          },
        })}
    />
  )
}

const LETTERS = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S'] as const

function MonthGrid({
  month,
  lines,
  today,
  selected,
  onSelect,
}: {
  month: YearMonth
  lines: readonly Line[]
  today: LocalDate
  selected: LocalDate | null
  onSelect: (day: LocalDate | null) => void
}) {
  const used = new Set(lines.map(markOf))
  const blanks = new Date(`${month}-01T00:00:00Z`).getUTCDay()
  const days = Array.from({ length: lastDayOf(month) }, (_, i) => dayIn(month, i + 1))
  const cells: (LocalDate | null)[] = [...Array.from({ length: blanks }, () => null), ...days]
  while (cells.length % 7 !== 0) cells.push(null)
  const weeks = Array.from({ length: cells.length / 7 }, (_, i) => cells.slice(i * 7, i * 7 + 7))
  return (
    <View style={styles.grid}>
      <View style={styles.week} importantForAccessibility="no-hide-descendants">
        {LETTERS.map((letter, i) => (
          <Txt key={String(i)} as="caption" tone="sub" align="center" style={styles.cell}>
            {letter}
          </Txt>
        ))}
      </View>
      {weeks.map((week, w) => (
        <View key={String(w)} style={styles.week}>
          {week.map((day, d) => {
            if (day === null) return <View key={String(d)} style={styles.cell} />
            const own = lines.filter((l) => l.on === day)
            const isLate = own.some((l) => l.kind === 'bill' && l.due.state === 'late')
            const isOpen = own.some((l) => l.kind === 'other' || l.due.state === 'due')
            const mark = own.length === 0 ? null : isLate ? 'late' : isOpen ? 'open' : 'done'
            const what =
              own.length === 0
                ? 'sem conta'
                : `${own.length === 1 ? '1 conta' : `${String(own.length)} contas`}${isLate ? ', atrasada' : isOpen ? '' : ', resolvida'}`
            return (
              <Press
                key={day}
                scaleTo={0.9}
                style={[
                  styles.cell,
                  styles.day,
                  day === today && styles.today,
                  day === selected && styles.selected,
                ]}
                accessibilityState={{ selected: day === selected }}
                accessibilityLabel={`${dayLabel(day, today)}: ${what}`}
                onPress={() => {
                  haptic.tick()
                  onSelect(day === selected ? null : day)
                }}
              >
                <Txt
                  as="subheadMedium"
                  tabular
                  maxFontSizeMultiplier={1.2}
                  tone={day === selected ? 'onInk' : day < today ? 'sub' : 'ink'}
                >
                  {Number(day.slice(8, 10))}
                </Txt>
                <View style={styles.markBox}>{mark !== null && <Mark kind={mark} />}</View>
              </Press>
            )
          })}
        </View>
      ))}
      <View style={styles.legend} importantForAccessibility="no-hide-descendants">
        {MARKS.filter(({ kind }) => used.has(kind)).map(({ kind, name }) => (
          <View key={kind} style={styles.legendItem}>
            <Mark kind={kind} />
            <Txt as="caption" tone="sub">
              {name}
            </Txt>
          </View>
        ))}
      </View>
    </View>
  )
}

type MarkKind = 'late' | 'open' | 'done'

const MARKS: readonly { kind: MarkKind; name: string }[] = [
  { kind: 'late', name: 'Atrasada' },
  { kind: 'open', name: 'A pagar' },
  { kind: 'done', name: 'Resolvida' },
]

const markOf = (line: Line): MarkKind =>
  line.kind === 'other' || line.due.state === 'due'
    ? 'open'
    : line.due.state === 'late'
      ? 'late'
      : 'done'

/** Cada situação tem forma, além da cor: losango, bolinha cheia e bolinha vazada. */
const Mark = ({ kind }: { kind: MarkKind }) => (
  <View
    style={
      kind === 'late' ? styles.diamond : kind === 'open' ? styles.dot : [styles.dot, styles.ring]
    }
  />
)

/** Mesmo valor e mesmo dia, com outro nome: só a pessoa sabe se é a conta. Até ela dizer, são duas. */
function Questions({ items }: { items: readonly BillQuestion[] }) {
  const { saving, settle } = useBillActions()
  if (items.length === 0) return null
  return (
    <Section title="É a mesma conta?">
      <View style={styles.stack}>
        {items.map((item) => {
          const { bill, charge, label } = item
          return (
            <Card key={`${bill.id}:${item.hash}`}>
              <Txt as="headline" numberOfLines={2}>
                {bill.name}
              </Txt>
              <Txt as="subhead">
                “{label}” também cobrou {formatBRL(charge.amountCents)},{' '}
                {onDay(charge.occurredOn, toLocalDate(new Date()))}. Se for a mesma conta, eu marco
                como paga quando ela vier. Até você responder, conto as duas na previsão.
              </Txt>
              <View style={styles.pair}>
                <View style={styles.flex}>
                  <Button
                    kind="quiet"
                    title="São duas"
                    label={`São duas: ${bill.name} e ${label}`}
                    disabled={saving}
                    onPress={() => void settle(item, false)}
                  />
                </View>
                <View style={styles.flex}>
                  <Button
                    title="É a mesma"
                    label={`É a mesma: ${bill.name} e ${label}`}
                    disabled={saving}
                    onPress={() => void settle(item, true)}
                  />
                </View>
              </View>
            </Card>
          )
        })}
      </View>
    </Section>
  )
}

/** O que se repete nos lançamentos e a pessoa ainda não disse o que é. */
function Found({ items, canSave }: { items: readonly SeriesItem[]; canSave: boolean }) {
  const gateway = useLedgerGateway()
  const sheet = useSheet()
  const { saving, run } = useBillActions()
  if (items.length === 0) return null
  const undo = (item: SeriesItem) => () =>
    undoSeriesDecision(gateway, item.series.seriesKey, item.series.cadence)
  const fixed = (item: SeriesItem) =>
    run(() => confirmSeries(gateway, item.series), `${item.label}: conta fixa.`, undo(item))
  return (
    <Section title="Achei nos lançamentos">
      <View style={styles.stack}>
        {items.slice(0, 6).map((item) => {
          const { series } = item
          const rise = series.priceChange
          return (
            <Card key={`${series.cadence}:${series.seriesKey}`}>
              <View style={styles.line}>
                <View style={styles.flex}>
                  <Txt as="headline" numberOfLines={2}>
                    {item.label}
                  </Txt>
                  <Txt as="footnote" tone="sub">
                    {formatBRL(series.typicalCents)}{' '}
                    {series.cadence === 'yearly' ? 'por ano' : 'por mês'}
                    {series.variable && ', o valor muda'}
                    {rise !== null &&
                      `. Subiu ${formatBRL(rise.to.amountCents - rise.from.amountCents)}`}
                  </Txt>
                </View>
              </View>
              <View style={styles.pair}>
                <View style={styles.flex}>
                  <Button
                    kind="quiet"
                    title="Ignorar"
                    label={`Ignorar: ${item.label}`}
                    disabled={saving}
                    onPress={() => {
                      void run(
                        () => ignoreSeries(gateway, series),
                        `${item.label} não aparece mais aqui.`,
                        undo(item),
                      )
                    }}
                  />
                </View>
                <View style={styles.flex}>
                  <Button
                    title="É conta fixa"
                    label={`É conta fixa: ${item.label}`}
                    disabled={saving}
                    onPress={() => {
                      if (!canSave) {
                        void fixed(item)
                        return
                      }
                      sheet.open({
                        title: 'Conferir a conta',
                        body: (
                          <BillForm
                            start={billFromSeries(item)}
                            onSaved={() => void confirmSeries(gateway, series)}
                          />
                        ),
                      })
                    }}
                  />
                </View>
              </View>
            </Card>
          )
        })}
      </View>
    </Section>
  )
}

/** Ditas fixas antes do cadastro existir: um toque e ganham vencimento. */
function Fixed({ items }: { items: readonly SeriesItem[] }) {
  const sheet = useSheet()
  return (
    <Section title="Fixas sem vencimento">
      <Group inset={16}>
        {items.map((item) => (
          <Row
            key={`${item.series.cadence}:${item.series.seriesKey}`}
            title={item.label}
            detail="Toque para eu lembrar do dia"
            chevron
            trailing={
              <Txt as="bodyMedium" tabular>
                {formatBRL(item.series.typicalCents)}
              </Txt>
            }
            onPress={() => {
              sheet.open({
                title: 'Conferir a conta',
                body: <BillForm start={billFromSeries(item)} />,
              })
            }}
          />
        ))}
      </Group>
    </Section>
  )
}

function Yearly({ data, today }: { data: BillsMonth; today: LocalDate }) {
  if (data.yearly.length === 0) return null
  return (
    <Section title="Contas do ano">
      <Card>
        <Txt as="statement">
          Guardando {formatBRL(data.yearlyReserveCents)} por mês, todas chegam cobertas.
        </Txt>
        {data.yearly.map((y) => (
          <View key={y.decision.id} style={styles.line} accessible>
            <View style={styles.flex}>
              <Txt as="bodyMedium" numberOfLines={1}>
                {y.label}
              </Txt>
              <Txt as="footnote" tone="sub">
                {capital(relativeDay(y.dueOn, today))}, {formatBRL(y.reserve.monthlyCents)} por mês
                até lá
              </Txt>
            </View>
            <Txt as="bodyMedium" tabular>
              {formatBRL(y.amountCents)}
            </Txt>
          </View>
        ))}
      </Card>
    </Section>
  )
}

const capital = (text: string) => text.charAt(0).toLocaleUpperCase('pt-BR') + text.slice(1)

const styles = StyleSheet.create({
  flex: { flex: 1 },
  stack: { gap: space.gap },
  pair: { flexDirection: 'row', gap: space.gap, marginTop: 14 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  amount: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  empty: { paddingVertical: 10 },
  bleed: { marginHorizontal: -16 },
  grid: { gap: 2, marginTop: 14 },
  week: { flexDirection: 'row' },
  cell: { flex: 1 },
  day: { height: 48, borderRadius: 14, alignItems: 'center', justifyContent: 'center', gap: 4 },
  today: { backgroundColor: color.fill },
  selected: { backgroundColor: color.ink },
  markBox: { height: 8, alignItems: 'center', justifyContent: 'center' },
  dot: { width: 7, height: 7, borderRadius: 3.5, backgroundColor: color.link },
  ring: { backgroundColor: 'transparent', borderWidth: 1.5, borderColor: color.income },
  diamond: {
    width: 7,
    height: 7,
    backgroundColor: color.warning,
    transform: [{ rotate: '45deg' }],
  },
  legend: { flexDirection: 'row', flexWrap: 'wrap', gap: 16, marginTop: 10 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 7 },
})
