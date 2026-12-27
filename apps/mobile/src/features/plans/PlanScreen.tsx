/** Um plano aberto: a resposta, quando dá, quanto guardar, por quê e quanto custa de verdade. */
import { formatBRL, formatSignedBRL } from '@financas/app-data/lib/format.ts'
import { useLedgerGateway } from '@financas/app-data/ledger/session/useLedger.ts'
import { LEDGER_ERROR_MESSAGES } from '@financas/app-data/ledger/domain/errors.ts'
import type { PlanItem, PlansData } from '@financas/app-data/plans/session/loadPlans.ts'
import { usePlans } from '@financas/app-data/plans/session/usePlans.ts'
import {
  ESTIMATE_NOTE,
  planMonth,
  renderChange,
  renderConfidence,
  renderLever,
  renderOpportunity,
  renderReason,
  savingReaches,
  spanText,
  sumCents,
  type CostLine,
  type PaymentOption,
  type PlanTextContext,
  type ScenarioId,
  type YearMonth,
} from '@financas/core'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Linking, StyleSheet, useWindowDimensions, View } from 'react-native'
import Animated, { FadeIn } from 'react-native-reanimated'

import { chart, color, motion, space } from '../../theme/tokens.ts'
import { Button, Card, Empty, Group, LinkButton, Row, Section, Tile } from '../../ui/blocks.tsx'
import {
  Banknote,
  Check,
  CreditCard,
  Flag,
  Inbox,
  Landmark,
  Minus,
  Pencil,
  PiggyBank,
  Plus,
  Trash,
  TrendingUp,
  UserRound,
  X,
} from '../../ui/icons.ts'
import { LinesSheet, type SheetLine } from '../../ui/LinesSheet.tsx'
import { BigMoney } from '../../ui/Money.tsx'
import { PushScreen } from '../../ui/PushScreen.tsx'
import { useSheet } from '../../ui/Sheet.tsx'
import { Skeleton } from '../../ui/Skeleton.tsx'
import { Slider } from '../../ui/Slider.tsx'
import { StrokeArt } from '../../ui/StrokeArt.tsx'
import { useToast } from '../../ui/Toast.tsx'
import { Txt } from '../../ui/Txt.tsx'
import { useOpenEntry } from '../entry/useOpenEntry.tsx'
import { relativeDay } from '../ledger/days.ts'
import { Failure } from '../session/Failure.tsx'
import { DepositForm } from './DepositForm.tsx'
import { PlanChart } from './PlanChart.tsx'
import { CostsForm, EditPlanForm, QuestionForm } from './PlanForms.tsx'
import { planArt } from './planLook.ts'
import { isGoodReason, usePlanText, verdictText } from './planText.ts'
import { usePlanActions } from './usePlanActions.ts'

export function PlanScreen() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const { result, reload } = usePlans()
  const plans = result?.ok === true ? result.value : null
  const item = plans?.items.find((i) => i.wish.id === id) ?? null
  return (
    <PushScreen title={item?.wish.title ?? 'Plano'}>
      {result === null && (
        <View style={styles.gutter}>
          <Skeleton height={420} round={26} />
        </View>
      )}
      {result?.ok === false && <Failure error={result.error} onRetry={reload} />}
      {plans !== null && item === null && (
        <View style={styles.gutter}>
          <Empty
            icon={Inbox}
            title="Este plano saiu da lista"
            text="Foi comprado, desistido ou excluído. Os decididos ficam no fim da tela Planos."
          />
        </View>
      )}
      {plans !== null && item !== null && <Ready plans={plans} item={item} />}
    </PushScreen>
  )
}

function Ready({ plans, item }: { plans: PlansData; item: PlanItem }) {
  const ctx = usePlanText(plans)
  const gateway = useLedgerGateway()
  const { width } = useWindowDimensions()
  const { evaluation, input } = item
  // A primeira resposta que a pessoa vê fica guardada, para um dia dizer que a data andou.
  const first = plans.available && item.change === null ? item.snapshot : null
  const id = item.wish.id
  const noted = useRef(false)
  useEffect(() => {
    if (first === null || noted.current) return
    noted.current = true
    void gateway.savePlanSnapshot(id, first)
  }, [first, gateway, id])
  const { progress } = evaluation
  const verdict = verdictText(evaluation, ctx)
  const percent = progress?.percent ?? 0
  return (
    <>
      <View style={styles.hero}>
        <StrokeArt
          name={planArt(item.wish.title, input.kind)}
          progress={percent / 100}
          width={Math.min(width - 96, 300)}
        />
        {progress !== null && (
          <Txt as="subhead" tone="sub" align="center" style={styles.caption}>
            {progress.savedCents >= progress.neededCents
              ? `${formatBRL(progress.savedCents)}, tudo separado`
              : `${formatBRL(progress.savedCents)} separados, ${String(percent)}% do caminho`}
          </Txt>
        )}
        <Txt
          as="verdict"
          align="center"
          accessibilityRole="header"
          tone={verdict.tone === 'good' ? 'income' : 'ink'}
        >
          {verdict.title}
        </Txt>
        <Txt tone="sub" align="center">
          {verdict.detail}
        </Txt>
      </View>

      <Change plans={plans} item={item} ctx={ctx} />
      <Questions plans={plans} item={item} />
      <Dates item={item} ctx={ctx} />
      <Saving key={String(input.chosenMonthlyCents)} plans={plans} item={item} ctx={ctx} />
      <Why item={item} ctx={ctx} months={plans.summary.months} />
      <Cost item={item} />
      <Payments plans={plans} item={item} ctx={ctx} />
      <Deposits plans={plans} item={item} />
      <Decide plans={plans} item={item} />
    </>
  )
}

/** A data andou desde a última visita: diz quanto e o que pesou, uma vez. */
function Change({ plans, item, ctx }: { plans: PlansData; item: PlanItem; ctx: PlanTextContext }) {
  const gateway = useLedgerGateway()
  const { change, snapshot } = item
  if (change === null || change.kind === 'same' || snapshot === null || !plans.available)
    return null
  const text = renderChange(item.wish.title, change, ctx).slice(item.wish.title.length + 2)
  return (
    <Section>
      <Card>
        <Txt as="headline">Mudou desde a última vez</Txt>
        <Txt as="subhead" tone="sub">
          {text.charAt(0).toLocaleUpperCase('pt-BR') + text.slice(1)}
        </Txt>
        <LinkButton
          title="Entendi"
          onPress={() => {
            void gateway.savePlanSnapshot(item.wish.id, snapshot)
          }}
        />
      </Card>
    </Section>
  )
}

function Questions({ plans, item }: { plans: PlansData; item: PlanItem }) {
  const sheet = useSheet()
  const { questions } = item.evaluation
  if (questions.length === 0) return null
  const required = questions.some((q) => q.required)
  return (
    <Section
      title={required ? 'Falta responder' : 'Deixe a conta mais certa'}
      {...(!required && { detail: 'Cada resposta troca uma suposição minha pelo seu número.' })}
    >
      <Group inset={16}>
        {questions.map((question) => (
          <Row
            key={question.id}
            title={question.text}
            titleLines={3}
            chevron
            onPress={() => {
              sheet.open({
                title: 'Responder',
                body: <QuestionForm plans={plans} item={item} question={question} />,
              })
            }}
          />
        ))}
      </Group>
    </Section>
  )
}

const SCENARIOS: readonly { id: ScenarioId; title: string; detail: string }[] = [
  { id: 'tight', title: 'Com aperto', detail: 'Reserva de 1 mês só' },
  { id: 'likely', title: 'Sem aperto', detail: 'A reserva fica inteira' },
  { id: 'conservative', title: 'Mesmo com meses ruins', detail: 'Renda fraca e gasto alto' },
]

function Dates({ item, ctx }: { item: PlanItem; ctx: PlanTextContext }) {
  const { evaluation } = item
  if (evaluation.cost === null) return null
  const { month } = evaluation.scenarios.likely
  const text = (id: ScenarioId) => {
    const s = evaluation.scenarios[id]
    if (s.month === null) return 'Sem data'
    return s.today ? 'Já dá' : capital(planMonth(s.month, ctx.today))
  }
  return (
    <Section title="Quando dá">
      <Card style={styles.flush}>
        {evaluation.trail.length > 1 && (
          <View style={styles.chart}>
            <PlanChart
              trail={evaluation.trail}
              month={month}
              today={ctx.today}
              label={
                month === null
                  ? 'O dinheiro livre não alcança o preço em 10 anos.'
                  : `O dinheiro livre alcança o preço em ${planMonth(month, ctx.today)}.`
              }
            />
            <View style={styles.legend} importantForAccessibility="no-hide-descendants">
              <Legend solid text="dinheiro livre" />
              <Legend text="o que a compra pede" />
            </View>
          </View>
        )}
        {SCENARIOS.map((s, i) => (
          <View key={s.id}>
            {i > 0 && <View style={styles.line} />}
            <Row
              title={s.title}
              detail={s.detail}
              trailing={
                <Txt
                  as={s.id === 'likely' ? 'headline' : 'body'}
                  tone={s.id === 'likely' ? 'ink' : 'sub'}
                >
                  {text(s.id)}
                </Txt>
              }
              label={`${s.title}: ${text(s.id)}. ${s.detail}.`}
            />
          </View>
        ))}
      </Card>
      <Txt as="footnote" tone="sub" style={styles.note}>
        {renderConfidence(evaluation, ctx)} {ESTIMATE_NOTE}
      </Txt>
    </Section>
  )
}

function Legend({ text, solid = false }: { text: string; solid?: boolean }) {
  return (
    <View style={styles.legendItem}>
      <View style={[styles.swatch, solid ? styles.solid : styles.dotted]} />
      <Txt as="caption" tone="sub">
        {text}
      </Txt>
    </View>
  )
}

const STEP = 1000

function Saving({ plans, item, ctx }: { plans: PlansData; item: PlanItem; ctx: PlanTextContext }) {
  const { save, saving } = usePlanActions()
  const toast = useToast()
  const { evaluation, input } = item
  const { contribution, progress } = evaluation
  const { incomeCents, spendingCents } = plans.summary
  const spare =
    incomeCents === null || spendingCents === null ? 0 : sumCents([incomeCents, -spendingCents])
  const saved = contribution?.chosenCents ?? null
  const start = saved ?? contribution?.suggestedCents ?? 0
  const [cents, setCents] = useState(start)
  if (contribution === null || progress === null) return null
  const remaining = Math.max(sumCents([progress.neededCents, -progress.savedCents]), 0)
  if (remaining === 0) return null

  // Até o dobro da sobra: dá para testar "e se eu apertar", sem prometer o impossível.
  const max = Math.max(roundUp(spare * 2), roundUp(start), 20 * STEP)
  const reaches = savingReaches(input, cents, {
    state: plans.input.settings.state,
    today: plans.today,
  })
  const over = cents > spare
  // O topo conta também o dinheiro livre que já existe; aqui, só o separado e o guardado.
  // Sem dizer, "espere até março" e "completa em agosto" parecem duas respostas.
  const { month } = evaluation.scenarios.likely
  const sooner = reaches !== null && month !== null && month < reaches
  return (
    <Section title="Guardando por mês">
      <Card>
        <BigMoney cents={cents} />
        <Txt as="subhead" tone={over ? 'warning' : 'sub'}>
          {cents === 0
            ? 'Arraste para ver em que mês o dinheiro completa.'
            : reaches === null
              ? 'Assim leva mais de 10 anos.'
              : `Só com o que você separar, completa em ${planMonth(reaches, ctx.today)}.${over ? ` É mais do que sobra num mês típico, ${formatBRL(Math.max(spare, 0))}.` : ''}`}
        </Txt>
        {sooner && (
          <Txt as="footnote" tone="sub">
            Usando também o dinheiro livre que você já tem, dá em {planMonth(month, ctx.today)}.
          </Txt>
        )}
        <View style={styles.slider}>
          <Slider
            value={cents}
            max={max}
            step={STEP}
            onChange={setCents}
            label="Quanto guardar por mês"
            valueText={formatBRL(cents)}
          />
        </View>
        {contribution.setAsideNowCents > 0 && (
          <Txt as="footnote" tone="sub">
            Desse dinheiro livre, hoje já dá para separar {formatBRL(contribution.setAsideNowCents)}{' '}
            sem mexer na reserva.
          </Txt>
        )}
        {contribution.toReserveCents > 0 && (
          <Txt as="footnote" tone="sub">
            Além disso, a reserva pede mais {formatBRL(contribution.toReserveCents)} por mês.
          </Txt>
        )}
        {cents !== (saved ?? -1) && cents > 0 && plans.available && (
          <Animated.View entering={FadeIn.duration(motion.quick)} style={styles.action}>
            <Button
              title={saving ? 'Salvando…' : `Combinar ${formatBRL(cents)} por mês`}
              kind="quiet"
              disabled={saving}
              onPress={() => {
                void save({ ...input, chosenMonthlyCents: cents }).then((problem) => {
                  toast(
                    problem === null
                      ? { text: 'Combinado. O app lembra quando a entrada cair.' }
                      : { tone: 'problem', text: problem },
                  )
                })
              }}
            />
          </Animated.View>
        )}
      </Card>
    </Section>
  )
}

/** Comprar hoje, com cada desconto nomeado (ADR 0055). */
function AccountSheet({ item, months }: { item: PlanItem; months: readonly YearMonth[] }) {
  const { account, contribution } = item.evaluation
  if (account === null) return null
  const { leftCents, reserveCents, reserveMonths, monthlyCostCents, spendingCents } = account
  const lines: SheetLine[] = [['Nas contas hoje, com a poupança', account.bankCents]]
  const add = (name: string, cents: number) => {
    if (cents !== 0) lines.push([name, cents])
  }
  add('Devido no cartão', -account.cardDebtCents)
  add('Separado para os outros planos', -account.guardedCents)
  add('Ainda entra neste mês', account.monthIncomeCents)
  add('Ainda sai neste mês', -account.monthRestCents)
  add('Esta compra, com os custos', -account.upfrontCents)
  const over = sumCents([leftCents, -reserveCents])
  const each =
    monthlyCostCents > 0
      ? `${formatBRL(spendingCents)} de gasto típico mais ${formatBRL(monthlyCostCents)} do custo de manter`
      : `${formatBRL(spendingCents)} de gasto típico`
  const now = contribution?.setAsideNowCents ?? 0
  return (
    <LinesSheet
      lines={lines}
      total={[leftCents < 0 ? 'Faltaria pagando hoje' : 'Ficaria pagando hoje', leftCents]}
    >
      {reserveCents === 0
        ? 'É uma compra pequena para a sua renda: não precisa esperar a reserva.'
        : `A reserva pede ${formatBRL(reserveCents)}: ${reserveMonths === 1 ? '1 mês' : `${String(reserveMonths)} meses`} de ${each}. ${over < 0 ? `Faltam ${formatBRL(-over)}.` : `Passa dela em ${formatBRL(over)}.`}`}
      {months.length > 0 && ` Típico é o valor do meio dos meses de ${spanText(months)}.`}
      {now > 0 &&
        ` Sem comprar, dá para separar ${formatBRL(now)} hoje: é o que fica acima da reserva, já descontado o que ainda sai.`}
    </LinesSheet>
  )
}

function Why({
  item,
  ctx,
  months,
}: {
  item: PlanItem
  ctx: PlanTextContext
  months: readonly YearMonth[]
}) {
  const sheet = useSheet()
  const { levers } = item.evaluation
  // O motivo que já está escrito embaixo do veredito não se repete aqui.
  const said = verdictText(item.evaluation, ctx).detail
  const reasons = item.evaluation.reasons.filter((reason) => renderReason(reason, ctx) !== said)
  if (reasons.length === 0 && levers.length === 0) return null
  const explain = item.evaluation.account !== null && (
    <View style={styles.action}>
      <Button
        title="De onde vem essa conta"
        kind="quiet"
        onPress={() => {
          sheet.open({
            title: 'De onde vem essa conta',
            body: <AccountSheet item={item} months={months} />,
          })
        }}
      />
    </View>
  )
  return (
    <>
      {reasons.length > 0 && (
        <Section title={reasons.length === item.evaluation.reasons.length ? 'Por quê' : 'E também'}>
          <Group inset={64}>
            {reasons.map((reason) => {
              const good = isGoodReason(reason)
              return (
                <Point
                  key={reason.code}
                  icon={good ? Check : reason.code === 'income_shift' ? TrendingUp : X}
                  tint={good ? color.income : color.sub}
                  text={renderReason(reason, ctx)}
                />
              )
            })}
          </Group>
          {explain}
        </Section>
      )}
      {levers.length > 0 && (
        <Section title="O que adianta">
          <Group inset={64}>
            {levers.map((lever) => (
              <Point
                key={`${lever.type}-${String(lever.cents)}`}
                icon={Flag}
                tint={chart[0]}
                text={renderLever(lever, ctx)}
              />
            ))}
          </Group>
          {reasons.length === 0 && explain}
        </Section>
      )}
    </>
  )
}

function Point({ icon, tint, text }: { icon: typeof Check; tint: string; text: string }) {
  return (
    <View style={styles.point} accessible>
      <Tile icon={icon} tint={tint} size={34} />
      <Txt as="subhead" style={styles.flex}>
        {text}
      </Txt>
    </View>
  )
}

function Cost({ item }: { item: PlanItem }) {
  const sheet = useSheet()
  const { cost } = item.evaluation
  if (cost === null) return null
  const alone = cost.lines.length === 0
  const once = cost.lines.filter((l) => l.when === 'once')
  const monthly = cost.lines.filter((l) => l.when === 'monthly')
  return (
    <Section title="Quanto custa de verdade">
      <Group inset={16}>
        <Money name="Preço" cents={cost.priceCents} />
        {once.map((line) => (
          <LineRow key={line.id} line={line} />
        ))}
        {once.length > 0 && <Money name="Para comprar" cents={cost.upfrontCents} strong />}
        {monthly.map((line) => (
          <LineRow key={line.id} line={line} />
        ))}
        {monthly.length > 0 && <Money name="Por mês" cents={cost.monthlyTotalCents} strong />}
        {monthly.length > 0 && <Money name="No primeiro ano" cents={cost.firstYearCents} strong />}
      </Group>
      {cost.notIncluded.length > 0 && (
        <Txt as="footnote" tone="sub" style={styles.note}>
          Ficou de fora: {cost.notIncluded.join('; ').toLocaleLowerCase('pt-BR')}.
        </Txt>
      )}
      {!alone && (
        <View style={styles.action}>
          <Button
            title="Ajustar os custos"
            kind="quiet"
            onPress={() => {
              sheet.open({ title: 'Ajustar os custos', body: <CostsForm item={item} /> })
            }}
          />
        </View>
      )}
    </Section>
  )
}

function Money({ name, cents, strong = false }: { name: string; cents: number; strong?: boolean }) {
  return (
    <View style={styles.money} accessible>
      <Txt as={strong ? 'headline' : 'body'} tone={strong ? 'ink' : 'sub'} style={styles.flex}>
        {name}
      </Txt>
      <Txt as={strong ? 'headline' : 'body'} tabular>
        {formatBRL(cents)}
      </Txt>
    </View>
  )
}

function LineRow({ line }: { line: CostLine }) {
  const detail = line.basis === 'user' ? 'Seu número' : line.note
  const { source } = line
  return (
    <Row
      title={line.label}
      detail={detail}
      detailLines={3}
      label={`${line.label}: ${formatSignedBRL(line.cents)}. ${detail}`}
      trailing={
        <Txt as="body" tabular tone={line.basis === 'user' ? 'ink' : 'sub'}>
          {line.cents < 0 ? formatSignedBRL(line.cents) : formatBRL(line.cents)}
        </Txt>
      }
      {...(source !== null && {
        onPress: () => {
          void Linking.openURL(source.url)
        },
      })}
    />
  )
}

const WAYS: Record<PaymentOption['mode'], { title: string; icon: typeof Check }> = {
  cash: { title: 'À vista', icon: Banknote },
  card: { title: 'Parcelado no cartão', icon: CreditCard },
  financing: { title: 'Financiado', icon: Landmark },
  consortium: { title: 'Consórcio', icon: UserRound },
}

const BLOCKED = {
  limit: 'Não cabe no limite',
  budget: 'Não cabe no mês',
  draw: 'Depende de sorteio ou lance',
} as const

function Payments({
  plans,
  item,
  ctx,
}: {
  plans: PlansData
  item: PlanItem
  ctx: PlanTextContext
}) {
  const { payments } = item.evaluation
  if (payments.length < 2) return null
  const guessed = payments.some((p) => p.basis === 'assumption')
  return (
    <Section title="Como pagar">
      <Group>
        {payments.map((option) => {
          const way = WAYS[option.mode]
          const when =
            option.month !== null
              ? `Dá em ${planMonth(option.month, ctx.today)}`
              : option.blockedBy === null
                ? 'Sem data'
                : BLOCKED[option.blockedBy]
          const parts = [
            option.months > 0
              ? `${option.upfrontCents > 0 ? `${formatBRL(option.upfrontCents)} de entrada e ` : ''}${String(option.months)}× de ${formatBRL(option.monthlyCents)}`
              : null,
            when,
            option.extraCents > 0 ? `${formatBRL(option.extraCents)} a mais` : null,
          ].filter((p) => p !== null)
          return (
            <Row
              key={option.mode}
              leading={
                <Tile icon={way.icon} tint={option.extraCents > 0 ? color.warning : color.sub} />
              }
              title={way.title}
              detail={parts.join('. ')}
              detailLines={3}
              trailing={
                <Txt as="bodyMedium" tabular>
                  {formatBRL(option.totalCents)}
                </Txt>
              }
            />
          )
        })}
      </Group>
      <Txt as="footnote" tone="sub" style={styles.note}>
        {guessed && 'Juros e prazos são médias públicas, não uma proposta. '}
        {renderOpportunity(
          item.evaluation,
          plans.input.insights.settings.savingsYearlyRateBasisPoints,
          ctx,
        ) ?? ''}
      </Txt>
    </Section>
  )
}

function Deposits({ plans, item }: { plans: PlansData; item: PlanItem }) {
  const sheet = useSheet()
  const gateway = useLedgerGateway()
  const toast = useToast()
  const open = (kind: 'add' | 'take') => {
    sheet.open({
      title: kind === 'add' ? 'Separar para o plano' : 'Tirar do plano',
      bare: true,
      body: <DepositForm item={item} kind={kind} />,
    })
  }
  if (!plans.available) return null
  const { deposits } = item
  return (
    <Section title="Separado">
      <View style={styles.two}>
        <View style={styles.flex}>
          <Button
            title="Separar"
            onPress={() => {
              open('add')
            }}
          />
        </View>
        {item.input.depositedCents > 0 && (
          <View style={styles.flex}>
            <Button
              title="Tirar"
              kind="quiet"
              onPress={() => {
                open('take')
              }}
            />
          </View>
        )}
      </View>
      {deposits.length > 0 && (
        <View style={styles.action}>
          <Group>
            {deposits.slice(0, 8).map((d) => (
              <Row
                key={d.id}
                leading={
                  <Tile
                    icon={d.amountCents > 0 ? Plus : Minus}
                    tint={d.amountCents > 0 ? color.income : color.sub}
                  />
                }
                title={d.amountCents > 0 ? 'Separou' : 'Tirou'}
                detail={capital(relativeDay(d.happenedOn, plans.today))}
                trailing={
                  <Txt as="bodyMedium" tabular>
                    {formatBRL(Math.abs(d.amountCents))}
                  </Txt>
                }
                label={`${d.amountCents > 0 ? 'Separou' : 'Tirou'} ${formatBRL(Math.abs(d.amountCents))}, ${relativeDay(d.happenedOn, plans.today)}. Toque para apagar.`}
                onPress={() => {
                  void gateway.deletePlanDeposit(d.id).then((result) => {
                    toast(
                      result.ok
                        ? {
                            text: 'Anotação apagada.',
                            undo: () => void gateway.addPlanDeposit(d),
                          }
                        : { tone: 'problem', text: LEDGER_ERROR_MESSAGES[result.error] },
                    )
                  })
                }}
              />
            ))}
          </Group>
        </View>
      )}
      <Txt as="footnote" tone="sub" style={styles.note}>
        O app só anota e protege esse valor nas contas. O dinheiro continua no seu banco.
        {deposits.length > 0 && ' Toque numa anotação para apagar.'}
      </Txt>
    </Section>
  )
}

function Decide({ plans, item }: { plans: PlansData; item: PlanItem }) {
  const router = useRouter()
  const sheet = useSheet()
  const openEntry = useOpenEntry()
  const { decide } = usePlanActions()
  const { wish } = item
  const leave = () => {
    if (router.canGoBack()) router.back()
    else router.replace('/planos')
  }
  const act = (icon: typeof Check, tint: string, title: string, onPress: () => void): ReactNode => (
    <Row leading={<Tile icon={icon} tint={tint} />} title={title} onPress={onPress} />
  )
  return (
    <Section title="Decidir">
      <Group>
        {act(Check, color.income, 'Comprei', () => {
          sheet.open({
            title: wish.title,
            body: (
              <BoughtSheet
                onOnly={() => {
                  sheet.close()
                  void decide(wish.id, 'bought', `${wish.title}: comprado.`).then((ok) => {
                    if (ok) leave()
                  })
                }}
                onEntry={() => {
                  openEntry({
                    start: {
                      kind: 'expense',
                      cents: item.input.price?.cents ?? 0,
                      description: wish.title,
                    },
                    onSaved: () => {
                      void decide(wish.id, 'bought', `${wish.title}: comprado e lançado.`).then(
                        (ok) => {
                          if (ok) leave()
                        },
                      )
                    },
                  })
                }}
              />
            ),
          })
        })}
        {act(PiggyBank, chart[3], 'Desisti, prefiro guardar', () => {
          void decide(
            wish.id,
            'gave_up',
            `${formatBRL(wish.amountCents)} que você decidiu não gastar.`,
          ).then((ok) => {
            if (ok) leave()
          })
        })}
        {act(Pencil, color.sub, 'Editar o plano', () => {
          sheet.open({ title: 'Editar o plano', body: <EditPlanForm plans={plans} item={item} /> })
        })}
        {act(Trash, color.expense, 'Excluir', () => {
          sheet.open({
            title: 'Excluir o plano?',
            body: <DeleteSheet item={item} onDone={leave} />,
          })
        })}
      </Group>
    </Section>
  )
}

function BoughtSheet({ onOnly, onEntry }: { onOnly: () => void; onEntry: () => void }) {
  return (
    <View style={styles.sheet}>
      <Txt tone="sub">
        Quer lançar o gasto agora? Assim o mês e a fatura já ficam certos. Se ele vem no extrato,
        deixe só marcado.
      </Txt>
      <Button title="Lançar o gasto" onPress={onEntry} />
      <Button title="Só marcar como comprado" kind="quiet" onPress={onOnly} />
    </View>
  )
}

function DeleteSheet({ item, onDone }: { item: PlanItem; onDone: () => void }) {
  const gateway = useLedgerGateway()
  const { close } = useSheet()
  const toast = useToast()
  const { once, saving } = usePlanActions()
  const [problem, setProblem] = useState<string | null>(null)
  return (
    <View style={styles.sheet}>
      <Txt tone="sub">
        O plano e o que você anotou nele somem de vez. Nenhum lançamento é apagado. Se só mudou de
        ideia, prefira “Desisti”: ele fica guardado e dá para voltar.
      </Txt>
      {problem !== null && (
        <Txt as="footnote" tone="expenseText" accessibilityLiveRegion="assertive">
          {problem}
        </Txt>
      )}
      <Button
        kind="danger"
        title={saving ? 'Excluindo…' : 'Excluir'}
        disabled={saving}
        onPress={() => {
          void once(() => gateway.deleteWish(item.wish.id)).then((error) => {
            if (error !== null) {
              setProblem(error)
              return
            }
            close()
            toast({ text: `${item.wish.title} excluído.` })
            onDone()
          })
        }}
      />
      <Button title="Cancelar" kind="quiet" onPress={close} />
    </View>
  )
}

const roundUp = (cents: number) => Math.ceil(Math.max(cents, 0) / STEP) * STEP
const capital = (text: string) => text.charAt(0).toLocaleUpperCase('pt-BR') + text.slice(1)

const styles = StyleSheet.create({
  flex: { flex: 1 },
  gutter: { paddingHorizontal: space.gutter },
  hero: { alignItems: 'center', paddingHorizontal: space.gutter + 8, paddingTop: 12, gap: 8 },
  caption: { marginTop: 14 },
  flush: { padding: 0, overflow: 'hidden' },
  chart: { paddingTop: 12 },
  legend: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 16,
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 10,
  },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  swatch: { width: 18, height: 0, borderTopWidth: 3 },
  solid: { borderColor: color.ink },
  dotted: { borderColor: color.trace, borderStyle: 'dotted' },
  line: { height: StyleSheet.hairlineWidth * 2, marginLeft: 16, backgroundColor: color.line },
  note: { marginTop: 10 },
  slider: { marginVertical: 8 },
  action: { marginTop: 12 },
  point: {
    minHeight: space.touch,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingHorizontal: 16,
    paddingVertical: 11,
  },
  money: {
    minHeight: space.touch,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  two: { flexDirection: 'row', gap: 10 },
  sheet: { gap: 14 },
})
