/** "Como estou, o que vem aí e o que faço agora": o próximo passo e o dinheiro livre. */
import { useToday, withPlans, type Today } from '@financas/app-data/daily/loadToday.ts'
import { formatBRL, formatSignedBRL } from '@financas/app-data/lib/format.ts'
import { usePlans } from '@financas/app-data/plans/session/usePlans.ts'
import {
  billsRightAfter,
  freeChoices,
  sumCents,
  type FreeMoney,
  type LocalDate,
  type NextStep,
  type UpcomingItem,
} from '@financas/core'
import { useRouter } from 'expo-router'
import { useState } from 'react'
import { StyleSheet, View } from 'react-native'
import Animated, { FadeIn, LinearTransition } from 'react-native-reanimated'

import { chart, color, motion, space } from '../../theme/tokens.ts'
import { Button, Card, DateTile, Group, Row, Section, Tile } from '../../ui/blocks.tsx'
import { Calendar, Flag, Inbox, Target, TriangleAlert } from '../../ui/icons.ts'
import { BigMoney, RowMoney } from '../../ui/Money.tsx'
import { useSheet } from '../../ui/Sheet.tsx'
import { Skeleton } from '../../ui/Skeleton.tsx'
import { Txt } from '../../ui/Txt.tsx'
import { useLargeText } from '../../ui/useLargeText.ts'
import { useOpenEntry } from '../entry/useOpenEntry.tsx'
import { daysAway, relativeDay } from '../ledger/days.ts'
import { useSyncStatus } from '../sync/LedgerDoor.tsx'
import { PendingList } from '../sync/SyncNote.tsx'
import { useFreeOnWidget } from '../phone/widget.ts'
import { FREE_NAMES, freeDetail, stepText, trailDayText } from './texts.ts'
import { TrailChart } from './TrailChart.tsx'

/** A linha mostra um mês; o cálculo olha cinco dias além, para alcançar o salário. */
const SHOWN_DAYS = 31

/** O dia lido uma vez só: o Início espalha as partes dele pela tela. */
export interface TodayView {
  value: Today
  step: NextStep
  /** Venceu, falta dinheiro ou não subiu: aparece sem rolar a tela. */
  urgent: boolean
}

/** null = ainda carregando; 'none' = não deu para calcular agora. */
export function useTodayView(today: LocalDate): TodayView | 'none' | null {
  const { pending } = useSyncStatus()
  const result = useToday(today, pending.filter((p) => p.refused !== null).length)
  const value = result?.ok === true ? result.value : null
  useFreeOnWidget(value?.free ?? null, today)
  // Os planos leem o histórico inteiro: o dinheiro livre não espera por eles.
  const { result: plans } = usePlans()
  if (result === null) return null
  if (value === null) return 'none'
  const step = plans?.ok === true ? withPlans(value, plans.value) : value.step
  const urgent =
    step.code === 'refused_entries' ||
    step.code === 'overdue_card' ||
    step.code === 'short' ||
    (step.code === 'due_soon' && step.item.lateSince !== undefined)
  return { value, step, urgent }
}

/** Os dois números que decidem o dia: quanto cabe por dia e quanto há para usar. */
export function MoneyNow({ view, today }: { view: TodayView | 'none' | null; today: LocalDate }) {
  const sheet = useSheet()
  const large = useLargeText()
  if (view === null) {
    return (
      <View style={styles.now}>
        <Skeleton height={NOW_HEIGHT} round={26} />
      </View>
    )
  }
  const value = view === 'none' ? null : view.value
  const free = value?.free ?? null
  if (value === null || free === null) return null
  const detail = freeDetail(free, today)
  const choices = freeChoices(free)
  const [only] = choices
  const two = choices.length > 1
  const until = `até ${relativeDay(free.until, today)}`
  return (
    <View style={styles.now}>
      <Card
        label={`Livre por dia ${until}: ${choices.map((c) => `${c.kind === 'plain' ? '' : `${FREE_NAMES[c.kind].toLowerCase()}, `}${formatBRL(c.perDayCents)}`).join('; ')}. Para usar, nas contas: ${formatBRL(value.cashCents)}. ${detail} De onde vem essa conta.`}
        onPress={() => {
          sheet.open({
            title: 'Livre por dia',
            body: <Explain free={free} value={value} today={today} />,
          })
        }}
      >
        {two ? (
          <>
            <Txt as="subheadMedium" tone="sub">
              Livre por dia {until}
            </Txt>
            <View style={[styles.pair, large && styles.pile]}>
              {choices.map((choice) => (
                <View key={choice.kind} style={!large && styles.flex}>
                  <BigMoney cents={choice.perDayCents} />
                  <Txt as="footnote" tone="sub">
                    {FREE_NAMES[choice.kind].toLowerCase()}
                  </Txt>
                </View>
              ))}
            </View>
            <Txt as="subheadMedium" tabular style={styles.nowDetail}>
              Para usar: {formatBRL(value.cashCents)}
            </Txt>
          </>
        ) : (
          <View style={[styles.pair, large && styles.pile]}>
            <View style={!large && styles.flex}>
              <Txt as="subheadMedium" tone="sub">
                {free.freeCents > 0 ? 'Livre por dia' : 'Sem folga'}
              </Txt>
              <BigMoney cents={only?.perDayCents ?? 0} />
              <Txt as="footnote" tone="sub">
                {until}
              </Txt>
            </View>
            <View style={!large && styles.flex}>
              <Txt as="subheadMedium" tone="sub">
                Para usar
              </Txt>
              <BigMoney cents={value.cashCents} />
              <Txt as="footnote" tone="sub">
                {value.savedCents > 0 ? `e ${formatBRL(value.savedCents)} guardados` : 'nas contas'}
              </Txt>
            </View>
          </View>
        )}
        <Txt
          as="footnote"
          tone={free.shortOn === null ? 'sub' : 'expenseText'}
          style={!two && styles.nowDetail}
        >
          {detail}
        </Txt>
        <View style={styles.why}>
          <Txt as="subheadMedium" tone="link">
            De onde vem essa conta
          </Txt>
        </View>
      </Card>
    </View>
  )
}

/** A altura do cartão de cima, para a tela não pular quando ele chega. */
const NOW_HEIGHT = 186

const STEP_LOOKS = {
  refused_entries: { icon: TriangleAlert, tint: color.warning },
  overdue_card: { icon: TriangleAlert, tint: color.expense },
  short: { icon: TriangleAlert, tint: color.expense },
  due_soon: { icon: Calendar, tint: color.warning },
  review: { icon: Inbox, tint: chart[0] },
  close_month: { icon: Flag, tint: chart[2] },
  plan_ready: { icon: Target, tint: color.income },
  set_aside: { icon: Target, tint: chart[5] },
} as const

/** O próximo passo. Urgente, vai numa linha só, logo abaixo dos números. */
export function StepCard({ view, today }: { view: TodayView; today: LocalDate }) {
  const { step, urgent } = view
  const { free } = view.value
  const router = useRouter()
  const sheet = useSheet()
  const openEntry = useOpenEntry()
  const text = stepText(step, today)
  // A fila de conferir já tem a linha dela no Início, com tudo junto.
  if (text === null || step.code === 'all_good' || step.code === 'review') return null
  const look = STEP_LOOKS[step.code]
  const act = () => {
    switch (step.code) {
      case 'refused_entries':
        sheet.open({ title: 'Envio dos lançamentos', body: <PendingList /> })
        return
      case 'overdue_card':
        router.push(`/conta/${step.accountId}`)
        return
      case 'short':
        if (free !== null) openList(free)
        return
      case 'due_soon': {
        const { item } = step
        const [cardId] = item.key.split(':')
        if (item.source === 'statement' && cardId !== undefined) router.push(`/conta/${cardId}`)
        // Lá dá para apontar o gasto que já existe: lançar de novo contaria em dobro.
        else if (item.source === 'bill') router.push('/contas-a-pagar')
        else {
          openEntry({
            start: { kind: 'expense', cents: -item.amountCents, description: item.label },
          })
        }
        return
      }
      case 'close_month':
        router.push('/fechamento')
        return
      case 'plan_ready':
      case 'set_aside':
        router.push(`/plano/${step.planId}`)
    }
  }
  const openList = (money: FreeMoney) => {
    sheet.open({ title: 'Próximos 30 dias', body: <AllItems free={money} today={today} /> })
  }
  if (urgent) {
    return (
      <Animated.View entering={FadeIn.duration(motion.quick)} style={styles.urgent}>
        <Group>
          <Row
            leading={<Tile icon={look.icon} tint={look.tint} />}
            title={text.title}
            titleLines={2}
            detail={`${text.detail} ${text.action}`}
            detailLines={2}
            label={`${text.title}. ${text.detail}. ${text.action}`}
            chevron
            onPress={act}
          />
        </Group>
      </Animated.View>
    )
  }
  return (
    <Section>
      <Animated.View entering={FadeIn.duration(motion.quick)} layout={LinearTransition}>
        <Card>
          <View style={styles.step}>
            <Tile icon={look.icon} tint={look.tint} />
            <View style={styles.flex}>
              <Txt as="headline">{text.title}</Txt>
              <Txt as="subhead" tone="sub">
                {text.detail}
              </Txt>
            </View>
          </View>
          <Button title={text.action} kind="quiet" onPress={act} />
        </Card>
      </Animated.View>
    </Section>
  )
}

/** O saldo dos próximos dias; em destaque, o dia mais apertado. */
export function TrailCard({ free, today }: { free: FreeMoney; today: LocalDate }) {
  const [index, setIndex] = useState<number | null>(null)
  const shown = free.trail.slice(0, SHOWN_DAYS)
  const picked = index === null ? undefined : shown[index]
  const lowest = shown.reduce((min, d) => (d.cents < min.cents ? d : min), shown[0] ?? free.lowest)
  const items = picked?.items ?? []
  return (
    <Section title="Próximos 30 dias">
      <Card style={styles.free}>
        <View style={styles.pad}>
          <Txt as="subheadMedium" tone="sub">
            {picked === undefined
              ? `Mais baixo: ${relativeDay(lowest.on, today)}`
              : trailDayText(picked, today)}
          </Txt>
          {picked === undefined ? (
            <BigMoney cents={lowest.cents} />
          ) : (
            <Txt as="statement" numberOfLines={2}>
              {items.length === 0
                ? 'Nada marcado neste dia'
                : items.map((i) => `${i.label} ${formatSignedBRL(i.amountCents)}`).join(', ')}
            </Txt>
          )}
          <Txt as="footnote" tone="sub">
            {picked === undefined
              ? 'Saldo para usar, só com o que já está marcado.'
              : 'Saldo no fim do dia, sem gastos novos.'}
          </Txt>
        </View>
        <TrailChart
          trail={shown}
          lowestOn={lowest.on}
          onSelect={setIndex}
          tag={relativeDay(lowest.on, today)}
          label={`Saldo previsto para 30 dias. O mais baixo é ${formatBRL(lowest.cents)}, ${relativeDay(lowest.on, today)}.`}
        />
        <View style={styles.axis} importantForAccessibility="no-hide-descendants">
          <Txt as="caption" tone="sub">
            Hoje
          </Txt>
          <Txt as="caption" tone="sub">
            30 dias
          </Txt>
        </View>
      </Card>
    </Section>
  )
}

/** A conta aberta, parcela por parcela: número que manda no dia tem de se explicar. */
function Explain({
  free,
  value: { cashCents, savedCents },
  today,
}: {
  free: FreeMoney
  value: Today
  today: LocalDate
}) {
  const committed = cashCents - free.lowest.cents
  const guarded = free.lowest.cents - free.freeCents
  const lines: [string, string][] = [
    ['Nas contas hoje', formatBRL(cashCents)],
    [`Previsto para sair até ${relativeDay(free.lowest.on, today)}`, formatSignedBRL(-committed)],
  ]
  if (guarded > 0) lines.push(['Separado para planos', formatSignedBRL(-guarded)])
  const after = billsRightAfter(free)
  lines.push(['Sobra', formatBRL(free.freeCents)])
  lines.push(['Dias, contando hoje', String(free.days)])
  const billsCents = sumCents(after.map((b) => b.amountCents))
  for (const { kind, freeCents, perDayCents } of freeChoices(free)) {
    if (kind === 'keeping') {
      lines.push([
        after.length === 1 ? 'Fatura que vence logo depois' : 'Faturas que vencem logo depois',
        formatSignedBRL(billsCents),
      ])
      lines.push(['Sobra guardando a fatura', formatBRL(freeCents)])
    }
    lines.push([
      kind === 'plain' ? 'Livre por dia' : `Por dia, ${FREE_NAMES[kind].toLowerCase()}`,
      formatBRL(perDayCents),
    ])
  }
  return (
    <View style={styles.explain}>
      <Group inset={16} onGlass>
        {lines.map(([name, value]) => (
          <View key={name} style={styles.line} accessible>
            <Txt tone="sub" style={styles.flex}>
              {name}
            </Txt>
            <Txt tabular>{value}</Txt>
          </View>
        ))}
      </Group>
      {after.length > 0 && (
        <Group onGlass>
          {after.map((item) => (
            <ItemRow key={item.key} item={item} today={today} />
          ))}
        </Group>
      )}
      <Txt as="subhead" tone="sub">
        {after.length > 0 &&
          `${after.length === 1 ? 'Esta fatura vence' : 'Estas faturas vencem'} logo depois da próxima entrada. Guardando, ela fica paga e a entrada sobra inteira; deixando, ela sai da entrada. `}
        {free.nextIncome === null
          ? 'Não achei uma entrada que se repete todo mês nem uma marcada, então a conta vai até o fim do mês.'
          : `A próxima entrada é ${free.nextIncome.label}, ${relativeDay(free.nextIncome.on, today)}, então o dinheiro precisa durar até a véspera.`}{' '}
        O app usa o ponto mais baixo do saldo dos próximos dias: gastando isso, nenhuma conta fica
        descoberta. Compra nova no cartão entra na fatura e já muda este número.
        {savedCents > 0 && ` Os ${formatBRL(savedCents)} da poupança ficam fora: são reserva.`}
      </Txt>
    </View>
  )
}

const monthShort = new Intl.DateTimeFormat('pt-BR', { month: 'short', timeZone: 'UTC' })

function ItemRow({ item, today }: { item: UpcomingItem; today: LocalDate }) {
  const router = useRouter()
  const sheet = useSheet()
  // A atrasada fica no dia em que venceu, não no de hoje.
  const date = new Date(`${item.lateSince ?? item.on}T00:00:00Z`)
  const title = item.source === 'statement' ? `Fatura ${item.label}` : item.label
  const [cardId] = item.key.split(':')
  const late = item.lateSince === undefined ? null : `Atrasada ${daysAway(item.lateSince, today)}`
  return (
    <Row
      leading={
        <DateTile
          day={String(date.getUTCDate())}
          month={monthShort.format(date).replace('.', '')}
        />
      }
      title={title}
      detail={late ?? (item.estimated ? 'Valor estimado' : 'Já marcado')}
      trailing={
        <RowMoney cents={item.amountCents} {...(late !== null && { tone: 'warning' as const })} />
      }
      label={`${late ?? relativeDay(item.on, today)}, ${title}, ${formatSignedBRL(item.amountCents)}`}
      {...(item.source === 'statement' &&
        cardId !== undefined && {
          onPress: () => {
            sheet.close()
            router.push(`/conta/${cardId}`)
          },
        })}
    />
  )
}

const FIRST_ITEMS = 3

export function Next({ free, step, today }: { free: FreeMoney; step: NextStep; today: LocalDate }) {
  const router = useRouter()
  const sheet = useSheet()
  const items = itemsOf(free)
  // A conta do cartão de cima não se repete aqui embaixo.
  const above = step.code === 'due_soon' ? step.item.key : null
  const shown = items.filter((item) => item.key !== above)
  if (shown.length === 0) return null
  const all = () => {
    sheet.open({ title: 'Próximos 30 dias', body: <AllItems free={free} today={today} /> })
  }
  return (
    <Section
      title="O que vem aí"
      onPress={() => {
        router.push('/contas-a-pagar')
      }}
    >
      <Group>
        {shown.slice(0, FIRST_ITEMS).map((item) => (
          <ItemRow key={item.key} item={item} today={today} />
        ))}
        {shown.length > FIRST_ITEMS && (
          <Row
            title={`Ver os ${String(items.length)} dos próximos 30 dias`}
            chevron
            onPress={all}
          />
        )}
      </Group>
    </Section>
  )
}

const itemsOf = (free: FreeMoney) => free.trail.slice(0, SHOWN_DAYS).flatMap((d) => d.items)

export function AllItems({ free, today }: { free: FreeMoney; today: LocalDate }) {
  const items = itemsOf(free)
  const total = (sign: 1 | -1) =>
    sumCents(items.filter((i) => i.amountCents * sign > 0).map((i) => i.amountCents))
  return (
    <View style={styles.explain}>
      <Txt tone="sub">
        Saem {formatBRL(Math.abs(total(-1)))} e entram {formatBRL(total(1))}. Conta que se repete e
        fatura aberta entram com valor estimado.
      </Txt>
      <Group onGlass>
        {items.map((item) => (
          <ItemRow key={item.key} item={item} today={today} />
        ))}
      </Group>
    </View>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  step: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 14 },
  now: { paddingHorizontal: space.gutter, marginTop: 20 },
  nowDetail: { marginTop: 10 },
  // O cartão inteiro responde ao toque; a linha dá altura de botão a quem mira nela.
  why: { minHeight: space.touch, justifyContent: 'center', marginBottom: -12 },
  pair: { flexDirection: 'row', gap: 16 },
  pile: { flexDirection: 'column' },
  urgent: { paddingHorizontal: space.gutter, marginTop: space.gap },
  free: { padding: 0, paddingTop: 16, overflow: 'hidden' },
  pad: { paddingHorizontal: 16, gap: 2, minHeight: 90 },
  axis: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingTop: 4,
  },
  explain: { gap: 16 },
  line: {
    minHeight: space.touch,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
})
