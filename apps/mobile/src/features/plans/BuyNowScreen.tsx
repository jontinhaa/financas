/** "E se eu comprar?": o que uma compra de hoje muda no dia, nas faturas e nos planos. */
import {
  loadSimulationBase,
  simulate,
  type SimulationBase,
} from '@financas/app-data/beforeBuying/session/simulationBase.ts'
import { useToday, type Today } from '@financas/app-data/daily/loadToday.ts'
import type { Account } from '@financas/app-data/ledger/domain/types.ts'
import { useLedgerData, useLedgerGateway } from '@financas/app-data/ledger/session/useLedger.ts'
import { formatBRL } from '@financas/app-data/lib/format.ts'
import { useLoad } from '@financas/app-data/lib/useLoad.ts'
import type { PlansData } from '@financas/app-data/plans/session/loadPlans.ts'
import { usePlans } from '@financas/app-data/plans/session/usePlans.ts'
import {
  compareCashOffer,
  monthName,
  freeChoices,
  planMonth,
  purchaseImpact,
  renderCashOffer,
  renderSimulation,
  spanText,
  sumCents,
  toLocalDate,
  type LocalDate,
  type PlanImpact,
  type SimulatedMonth,
  type Simulation,
  type YearMonth,
} from '@financas/core'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useCallback, useMemo, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import Animated, { FadeIn, FadeInDown } from 'react-native-reanimated'

import { FREE_NAMES } from '../today/texts.ts'
import { color, motion, space } from '../../theme/tokens.ts'
import { Button, Card, Group, Row, Section, Tile } from '../../ui/blocks.tsx'
import { Chip, ChipRow } from '../../ui/Chip.tsx'
import { Field } from '../../ui/Field.tsx'
import { Check, Target, TriangleAlert } from '../../ui/icons.ts'
import { AmountDisplay, Keypad } from '../../ui/Keypad.tsx'
import { MoneyField } from '../../ui/MoneyField.tsx'
import { Press } from '../../ui/Press.tsx'
import { PushScreen } from '../../ui/PushScreen.tsx'
import { LinesSheet } from '../../ui/LinesSheet.tsx'
import { useSheet } from '../../ui/Sheet.tsx'
import { Skeleton } from '../../ui/Skeleton.tsx'
import { Txt } from '../../ui/Txt.tsx'
import { ACCOUNT_LOOKS } from '../accounts/looks.ts'
import { useOpenEntry } from '../entry/useOpenEntry.tsx'
import { Failure } from '../session/Failure.tsx'

const TIMES = [1, 2, 3, 4, 5, 6, 8, 10, 12, 18, 24] as const

export function BuyNowScreen() {
  const gateway = useLedgerGateway()
  const { status, accounts, categories } = useLedgerData()
  const [today] = useState(() => toLocalDate(new Date()))
  const load = useCallback(
    () => loadSimulationBase(gateway, { accounts, categories, today }),
    [gateway, accounts, categories, today],
  )
  const { result: base, reload } = useLoad(`comprar:${status}`, load)
  const daily = useToday(today, 0)
  const { result: plans } = usePlans()
  const ready = status !== 'loading' && base !== null && daily !== null && plans !== null
  return (
    <PushScreen title="E se eu comprar?">
      <View style={styles.page}>
        {!ready && <Skeleton height={420} round={26} />}
        {ready && !base.ok && <Failure error={base.error} onRetry={reload} />}
        {ready && base.ok && (
          <Simulator
            today={today}
            base={base.value}
            daily={daily.ok ? daily.value : null}
            plans={plans.ok ? plans.value : null}
          />
        )}
      </View>
    </PushScreen>
  )
}

function Simulator({
  today,
  base,
  daily,
  plans,
}: {
  today: LocalDate
  base: SimulationBase
  daily: Today | null
  plans: PlansData | null
}) {
  const params = useLocalSearchParams<{
    valor?: string
    nome?: string
    parcelas?: string
    conta?: string
  }>()
  const { accounts } = useLedgerData()
  const sources = accounts.filter((a) => a.archivedAt === null && a.kind !== 'savings')
  const [cents, setCents] = useState(() => whole(params.valor) ?? 0)
  const [name, setName] = useState(params.nome ?? '')
  const [accountId, setAccountId] = useState(
    () =>
      (
        sources.find((a) => a.id === params.conta) ??
        sources.find((a) => a.card !== null) ??
        sources[0]
      )?.id ?? null,
  )
  const [times, setTimes] = useState(() => {
    const asked = whole(params.parcelas) ?? 1
    return Math.min(48, Math.max(1, asked))
  })
  const [typing, setTyping] = useState(cents === 0)
  const account = sources.find((a) => a.id === accountId) ?? null
  const isCard = account?.card != null
  const installments = isCard ? times : 1

  return (
    <View style={styles.stack}>
      <Press
        scaleTo={1}
        reveal
        accessibilityLabel={`Valor da compra: ${formatBRL(cents)}. Tocar para mudar.`}
        onPress={() => {
          setTyping(true)
        }}
      >
        <AmountDisplay cents={cents} />
      </Press>
      <View style={styles.bleed}>
        <ChipRow>
          {sources.map((a) => (
            <Chip
              key={a.id}
              title={a.card === null ? `${a.name}, à vista` : a.name}
              icon={ACCOUNT_LOOKS[a.kind].icon}
              tint={ACCOUNT_LOOKS[a.kind].tint}
              selected={a.id === accountId}
              onPress={() => {
                setAccountId(a.id)
              }}
            />
          ))}
        </ChipRow>
      </View>
      {isCard && (
        <View style={styles.bleed}>
          <ChipRow>
            {(TIMES.includes(times as (typeof TIMES)[number]) ? TIMES : [...TIMES, times]).map(
              (n) => (
                <Chip
                  key={n}
                  title={n === 1 ? 'À vista' : `${String(n)}×`}
                  label={n === 1 ? 'Uma vez no cartão' : `${String(n)} vezes`}
                  selected={n === times}
                  onPress={() => {
                    setTimes(n)
                  }}
                />
              ),
            )}
          </ChipRow>
        </View>
      )}
      {typing ? (
        <Animated.View entering={FadeInDown.duration(motion.quick)} style={styles.stack}>
          <Keypad cents={cents} onChange={setCents} />
          <Button
            title="Ver o que muda"
            disabled={cents === 0}
            onPress={() => {
              setTyping(false)
            }}
          />
        </Animated.View>
      ) : (
        account !== null &&
        cents > 0 && (
          <Answer
            key={`${String(cents)}:${account.id}:${String(installments)}`}
            today={today}
            base={base}
            daily={daily}
            plans={plans}
            account={account}
            cents={cents}
            installments={installments}
            name={name}
            onName={setName}
          />
        )
      )}
      {account === null && (
        <Txt tone="sub" align="center">
          Cadastre uma conta ou um cartão para fazer a conta.
        </Txt>
      )}
    </View>
  )
}

const VERDICTS: Record<Simulation['verdict'], { title: string; good: boolean }> = {
  fits: { title: 'Cabe com folga', good: true },
  tight: { title: 'Cabe, mas aperta', good: false },
  no_fit: { title: 'Não cabe agora', good: false },
  limit_only: { title: 'Cabe só no limite', good: false },
  unknown: { title: 'Falta histórico para dizer', good: false },
}

function Answer({
  today,
  base,
  daily,
  plans,
  account,
  cents,
  installments,
  name,
  onName,
}: {
  today: LocalDate
  base: SimulationBase
  daily: Today | null
  plans: PlansData | null
  account: Account
  cents: number
  installments: number
  name: string
  onName: (name: string) => void
}) {
  const router = useRouter()
  const sheet = useSheet()
  const openEntry = useOpenEntry()
  const isCard = account.card !== null
  const [cashOffer, setCashOffer] = useState(0)
  const ctx = { today, money: formatBRL, emoji: false }

  const simulation = useMemo(
    () =>
      simulate(
        base,
        { totalCents: cents, installments, cardId: isCard ? account.id : null },
        today,
      ),
    [base, cents, installments, isCard, account.id, today],
  )
  const impacts = useMemo(
    () =>
      plans === null
        ? []
        : purchaseImpact(plans.input, { cents, installments, accountId: account.id }),
    [plans, cents, installments, account.id],
  )
  const [, ...details] = renderSimulation(
    simulation,
    {
      item: '',
      totalCents: cents,
      installments,
      cardName: isCard ? account.name : null,
      endingLabel: (id) => base.groupNames.get(id),
    },
    ctx,
  ).split('\n')
  const free = daily?.free ?? null
  // No cartão o dinheiro só sai na fatura: a diferença do dia vale para o que sai da conta hoje.
  const before = isCard || free === null ? [] : freeChoices(free)
  const after = isCard || free === null ? [] : freeChoices(free, cents)
  const moved = impacts.filter((i) => i.delayMonths !== 0)
  const [first] = moved
  // Verde ao lado de "atrasa o plano" seria meia verdade.
  const verdict =
    simulation.verdict === 'fits' && first !== undefined
      ? { title: `Cabe, mas ${delayText(first)}`, good: false }
      : VERDICTS[simulation.verdict]
  const tightest = simulation.months.find((m) => m.month === simulation.tightestMonth)

  return (
    <Animated.View
      entering={FadeIn.duration(motion.quick)}
      accessibilityLiveRegion="polite"
      style={styles.bleed}
    >
      <Card style={styles.first}>
        <Txt as="verdict" tone={verdict.good ? 'income' : 'ink'} accessibilityRole="header">
          {verdict.title}
        </Txt>
        {installments > 1 && (
          <Txt as="headline">
            {installments}× de {formatBRL(simulation.installmentCents)}
          </Txt>
        )}
        {details.map((line) => (
          <Txt key={line} as="subhead" tone="sub">
            {line}
          </Txt>
        ))}
        {tightest?.parts != null && (
          <Button
            title="De onde vem essa conta"
            kind="quiet"
            onPress={() => {
              sheet.open({
                title: 'De onde vem essa conta',
                body: <SlackSheet month={tightest} averageMonths={simulation.averageMonths} />,
              })
            }}
          />
        )}
      </Card>

      {before.length > 0 && (
        <Section title="Seu dia a dia">
          <Card>
            {before.map(({ kind, perDayCents }, i) => {
              const left = after[i]?.perDayCents ?? 0
              return (
                <View key={kind} style={styles.day}>
                  {kind !== 'plain' && <Txt as="subheadMedium">{FREE_NAMES[kind]}</Txt>}
                  <View style={styles.change}>
                    <Before title="Livre por dia hoje" cents={perDayCents} />
                    <Before title="Se você comprar" cents={left} strong />
                  </View>
                  {left === 0 && (
                    <Txt as="footnote" tone="warning">
                      {kind === 'keeping'
                        ? 'Não dá para comprar e guardar a fatura.'
                        : 'Passa do que está livre até a próxima entrada.'}
                    </Txt>
                  )}
                </View>
              )
            })}
          </Card>
        </Section>
      )}

      {isCard && simulation.months.length > 0 && (
        <Section title="Nas faturas">
          <Group inset={16}>
            {simulation.months.slice(0, 6).map((m) => (
              <Row
                key={m.month}
                title={capital(monthName(m.month))}
                detail={`Sem a compra, ${formatBRL(m.billCents)}`}
                trailing={
                  <Txt as="bodyMedium" tabular>
                    {formatBRL(sumCents([m.billCents, m.purchaseCents]))}
                  </Txt>
                }
              />
            ))}
          </Group>
        </Section>
      )}

      {impacts.length > 0 && (
        <Section title="Nos seus planos">
          <Group>
            {moved.length === 0 ? (
              <Row
                leading={<Tile icon={Check} tint={color.income} />}
                title="Nenhuma data muda"
                detail="Os seus planos continuam de pé."
              />
            ) : (
              moved.map((impact) => (
                <Row
                  key={impact.planId}
                  leading={
                    <Tile
                      icon={impact.delayMonths === null ? TriangleAlert : Target}
                      tint={color.warning}
                    />
                  }
                  title={impact.title}
                  detail={impactText(impact, today)}
                  detailLines={2}
                />
              ))
            )}
          </Group>
        </Section>
      )}

      {installments > 1 && (
        <Section title="Tem desconto à vista?">
          <Card>
            <MoneyField label="Preço à vista" cents={cashOffer} onChange={setCashOffer} />
            {cashOffer > 0 && (
              <Txt as="subhead" tone="sub" accessibilityLiveRegion="polite">
                {renderCashOffer(
                  compareCashOffer({
                    installmentTotalCents: cents,
                    installments,
                    cashCents: cashOffer,
                  }),
                  { cashCents: cashOffer, installmentTotalCents: cents, installments },
                  simulate(base, { totalCents: cashOffer, installments: 1, cardId: null }, today),
                  ctx,
                )}
              </Txt>
            )}
          </Card>
        </Section>
      )}

      <Section title="E agora?">
        <View style={styles.stack}>
          <Field
            label="O que é"
            value={name}
            onChangeText={onName}
            placeholder="Fone, tênis, geladeira…"
            maxLength={60}
          />
          <Button
            title="Comprei, lançar"
            onPress={() => {
              openEntry({
                start: {
                  kind: 'expense',
                  cents,
                  accountId: account.id,
                  installments,
                  description: name.trim(),
                },
                onSaved: () => {
                  if (router.canGoBack()) router.back()
                },
              })
            }}
          />
          <Button
            title="Guardar como plano"
            kind="quiet"
            onPress={() => {
              router.push({
                pathname: '/plano/novo',
                params: {
                  frase: `quero ${name.trim()} por ${formatBRL(cents)}`,
                },
              })
            }}
          />
        </View>
      </Section>
    </Animated.View>
  )
}

function Before({
  title,
  cents,
  strong = false,
}: {
  title: string
  cents: number
  strong?: boolean
}) {
  return (
    <View style={styles.before} accessible>
      <Txt as="footnote" tone="sub">
        {title}
      </Txt>
      <Txt as="statement" tabular tone={strong ? 'ink' : 'sub'}>
        {formatBRL(cents)}
      </Txt>
    </View>
  )
}

const delayText = ({ title, delayMonths }: PlanImpact) =>
  delayMonths === null
    ? `deixa ${title} sem data`
    : `atrasa ${title} em ${delayMonths === 1 ? '1 mês' : `${String(delayMonths)} meses`}`

function SlackSheet({
  month: { month, parts, purchaseCents, slackCents },
  averageMonths,
}: {
  month: SimulatedMonth
  averageMonths: readonly YearMonth[]
}) {
  if (parts === null || slackCents === null) return null
  const average = parts.basis === 'average'
  const span = spanText(averageMonths)
  return (
    <LinesSheet
      lines={[
        [
          average ? `Entra por mês, média de ${span}` : `Entra em ${monthName(month)}`,
          parts.incomeCents,
        ],
        [
          average ? `Sai fora do cartão, média de ${span}` : 'Gasto previsto para o mês',
          -parts.spentCents,
        ],
        ...(parts.billsCents === 0
          ? []
          : [[`Faturas de ${monthName(month)}`, -parts.billsCents] as const]),
        [`Esta compra em ${monthName(month)}`, -purchaseCents],
      ]}
      total={[slackCents < 0 ? 'Falta' : 'Folga', slackCents]}
    >
      {average
        ? 'Para os próximos meses, o app usa a média, porque ainda não dá para saber o que vai sair.'
        : 'O gasto previsto é o mesmo do Início e dos Painéis: o que já saiu, as contas em aberto e o ritmo do dia a dia.'}
    </LinesSheet>
  )
}

function impactText(impact: PlanImpact, today: LocalDate): string {
  const { before, after, delayMonths } = impact
  if (delayMonths === null || after.month === null) return 'Fica sem data para dar.'
  const months = delayMonths === 1 ? '1 mês' : `${String(delayMonths)} meses`
  return `Atrasa ${months}: de ${before.month === null ? 'sem data' : planMonth(before.month, today)} para ${planMonth(after.month, today)}.`
}

const whole = (text: string | undefined) =>
  text !== undefined && /^\d{1,11}$/.test(text) ? Number(text) : null
const capital = (text: string) => text.charAt(0).toLocaleUpperCase('pt-BR') + text.slice(1)

const styles = StyleSheet.create({
  page: { paddingHorizontal: space.gutter },
  stack: { gap: 14 },
  bleed: { marginHorizontal: -space.gutter },
  first: { marginHorizontal: space.gutter },
  day: { gap: 6, paddingVertical: 4 },
  change: { flexDirection: 'row', gap: 16 },
  before: { flex: 1, gap: 2 },
})
