/** O que a pessoa quer comprar, com a resposta de cada um: pode, espere até quando, ou não. */
import { splitReserve } from '@financas/app-data/goals/goals.ts'
import { formatBRL } from '@financas/app-data/lib/format.ts'
import { LEDGER_ERROR_MESSAGES } from '@financas/app-data/ledger/domain/errors.ts'
import type { Wish } from '@financas/app-data/ledger/domain/types.ts'
import { useLedgerGateway } from '@financas/app-data/ledger/session/useLedger.ts'
import type { PlanItem, PlansData } from '@financas/app-data/plans/session/loadPlans.ts'
import { usePlans } from '@financas/app-data/plans/session/usePlans.ts'
import { spanText, sumCents, type PlanTextContext } from '@financas/core'
import { useRouter } from 'expo-router'
import { StyleSheet, useWindowDimensions, View } from 'react-native'
import Animated, { FadeIn, LinearTransition } from 'react-native-reanimated'

import { color, motion, space } from '../../theme/tokens.ts'
import { Card, Group, LinkButton, Row, Section, Tile } from '../../ui/blocks.tsx'
import { ChevronRight, ShoppingCart, Sparkles } from '../../ui/icons.ts'
import { LinesSheet } from '../../ui/LinesSheet.tsx'
import { useSheet } from '../../ui/Sheet.tsx'
import { BigMoney } from '../../ui/Money.tsx'
import { TabScreen } from '../../ui/shell.tsx'
import { Skeleton } from '../../ui/Skeleton.tsx'
import { StrokeArt } from '../../ui/StrokeArt.tsx'
import { useToast } from '../../ui/Toast.tsx'
import { Txt } from '../../ui/Txt.tsx'
import { ReserveRow } from './ReserveRow.tsx'
import { GoalsSection, useGoals } from '../goals/GoalsSection.tsx'
import { onDay } from '../ledger/days.ts'
import { Failure } from '../session/Failure.tsx'
import { planArt, planTile } from './planLook.ts'
import { shortWhen, usePlanText, verdictText } from './planText.ts'

export function PlansScreen() {
  const { result, reload } = usePlans()
  const plans = result?.ok === true ? result.value : null
  const ctx = usePlanText(plans)
  return (
    <TabScreen title="Planos">
      {result === null && (
        <View style={styles.gutter}>
          <Skeleton height={300} round={26} />
        </View>
      )}
      {result?.ok === false && <Failure error={result.error} onRetry={reload} />}
      {plans !== null && <Ready plans={plans} ctx={ctx} />}
    </TabScreen>
  )
}

function Ready({ plans, ctx }: { plans: PlansData; ctx: PlanTextContext }) {
  const router = useRouter()
  const { items, summary } = plans
  const spare =
    summary.incomeCents === null || summary.spendingCents === null
      ? null
      : sumCents([summary.incomeCents, -summary.spendingCents])
  const sheet = useSheet()
  const goals = useGoals()
  const { others, reserve } = splitReserve(goals ?? [])
  const goalCents = sumCents(others.map((g) => g.savedCents))
  const total = sumCents([summary.guardedCents, goalCents])
  return (
    <>
      {(items.length > 0 || goalCents > 0) && (
        <View style={styles.head}>
          <Txt as="subheadMedium" tone="sub">
            Separado para o que você quer
          </Txt>
          <BigMoney cents={total} as="heroSmall" />
          {goalCents > 0 && items.length > 0 && (
            <Txt as="subhead" tone="sub">
              {formatBRL(summary.guardedCents)} em planos e {formatBRL(goalCents)} em metas.
            </Txt>
          )}
          {spare !== null && (
            <>
              <Txt as="subhead" tone="sub">
                {spare > 0
                  ? `Num mês típico, sobram ${formatBRL(spare)}.`
                  : 'Num mês típico, hoje não sobra dinheiro.'}
              </Txt>
              <LinkButton
                title="De onde vem essa conta"
                align="start"
                onPress={() => {
                  sheet.open({
                    title: 'Num mês típico',
                    body: <TypicalSheet summary={summary} />,
                  })
                }}
              />
            </>
          )}
        </View>
      )}

      <View style={styles.stack}>
        {items.map((item) => (
          <Animated.View
            key={item.wish.id}
            entering={FadeIn.duration(motion.quick)}
            layout={LinearTransition}
          >
            <PlanCard item={item} ctx={ctx} many={items.length > 1} />
          </Animated.View>
        ))}
      </View>

      <View style={[styles.stack, items.length > 0 && styles.more]}>
        <Card
          onPress={() => {
            router.push('/plano/novo')
          }}
          label={
            items.length === 0 ? 'O que você quer comprar? Montar um plano' : 'Montar outro plano'
          }
        >
          {items.length === 0 && <EmptyArt />}
          <View style={styles.line}>
            <Tile icon={Sparkles} tint={color.link} />
            <View style={styles.flex}>
              <Txt as="headline">
                {items.length === 0 ? 'O que você quer comprar?' : 'O que mais você quer?'}
              </Txt>
              <Txt as="footnote" tone="sub">
                Diga “quero um carro”. O app soma o custo de manter e diz em que mês dá.
              </Txt>
            </View>
            <ChevronRight size={18} color={color.faint} strokeWidth={2.4} />
          </View>
        </Card>
        <Card
          onPress={() => {
            router.push('/comprar')
          }}
          label="Vai comprar algo agora? Veja o que muda antes"
        >
          <View style={styles.line}>
            <Tile icon={ShoppingCart} tint={color.warning} />
            <View style={styles.flex}>
              <Txt as="headline">Vai comprar algo agora?</Txt>
              <Txt as="footnote" tone="sub">
                Veja o que muda no seu dia e nos planos antes de gastar.
              </Txt>
            </View>
            <ChevronRight size={18} color={color.faint} strokeWidth={2.4} />
          </View>
        </Card>
      </View>

      <ReserveRow summary={summary} goal={reserve} />
      <GoalsSection goals={others} />
      {plans.decided.length > 0 && <Decided plans={plans} />}
      {!plans.available && (
        <Txt as="footnote" tone="sub" style={styles.note}>
          O servidor ainda não guarda os detalhes dos planos. Por enquanto, a conta usa o nome, o
          preço e as suposições de cada tipo.
        </Txt>
      )}
    </>
  )
}

function TypicalSheet({ summary }: { summary: PlansData['summary'] }) {
  const { incomeCents, spendingCents, months } = summary
  if (incomeCents === null || spendingCents === null) return null
  const left = sumCents([incomeCents, -spendingCents])
  return (
    <LinesSheet
      lines={[
        ['Entra num mês típico', incomeCents],
        ['Sai num mês típico, sem parcelas', -spendingCents],
      ]}
      total={[left < 0 ? 'Falta' : 'Sobra', left]}
    >
      {months.length === 0
        ? 'São os valores que você informou.'
        : `Típico é o valor do meio dos meses de ${spanText(months)}: um mês fora da curva não muda a data de um plano. Os Painéis usam a média dos últimos 3 meses, que acompanha melhor o mês que está correndo. Por isso os dois números não são iguais.`}
    </LinesSheet>
  )
}

function EmptyArt() {
  const { width } = useWindowDimensions()
  return (
    <View style={styles.art}>
      <StrokeArt name="bag" progress={0} width={Math.min(width - 112, 240)} />
    </View>
  )
}

function PlanCard({ item, ctx, many }: { item: PlanItem; ctx: PlanTextContext; many: boolean }) {
  const router = useRouter()
  const { width } = useWindowDimensions()
  const { wish, evaluation } = item
  const { progress } = evaluation
  const verdict = verdictText(evaluation, ctx)
  const percent = progress?.percent ?? 0
  const missing =
    progress === null ? null : Math.max(sumCents([progress.neededCents, -progress.savedCents]), 0)
  const money =
    progress === null || missing === null
      ? verdict.detail
      : missing === 0
        ? `${formatBRL(progress.savedCents)} separados`
        : `Faltam ${formatBRL(missing)} de ${formatBRL(progress.neededCents)}`
  return (
    <Card
      onPress={() => {
        router.push(`/plano/${wish.id}`)
      }}
      label={`${wish.title}. ${verdict.title}. ${money}. ${String(percent)}% separado.`}
    >
      <View style={styles.cardHead}>
        <Txt as="headline" style={styles.flex} numberOfLines={2}>
          {wish.title}
        </Txt>
        <Txt as="subheadMedium" tone="sub" tabular>
          {percent}%
        </Txt>
      </View>
      <View style={styles.art}>
        <StrokeArt
          name={planArt(wish.title, item.input.kind)}
          progress={percent / 100}
          // Com vários planos, cabem dois por tela: o desenho grande fica para o único.
          width={Math.min(width - 112, many ? 150 : 260)}
        />
      </View>
      <Txt as="title" tone={verdict.tone === 'good' ? 'income' : 'ink'}>
        {verdict.title}
      </Txt>
      <Txt as="subhead" tone="sub">
        {money}
      </Txt>
    </Card>
  )
}

/** O que já saiu da lista: comprado ou desistido, com o que deixou de gastar. */
function Decided({ plans }: { plans: PlansData }) {
  const gateway = useLedgerGateway()
  const toast = useToast()
  const gaveUp = plans.decided.filter((w) => w.status === 'gave_up')
  const saved = sumCents(gaveUp.map((w) => w.amountCents))
  const back = (wish: Wish) => {
    void gateway.setWishStatus(wish.id, 'still_want').then((result) => {
      toast(
        result.ok
          ? {
              text: `${wish.title} voltou para os planos.`,
              undo: () => void gateway.setWishStatus(wish.id, wish.status),
            }
          : { tone: 'problem', text: LEDGER_ERROR_MESSAGES[result.error] },
      )
    })
  }
  return (
    <Section
      title="Já decididos"
      {...(saved > 0 && { detail: `${formatBRL(saved)} que você preferiu não gastar` })}
    >
      <Group>
        {plans.decided.slice(0, 5).map((wish) => (
          <Row
            key={wish.id}
            leading={<Tile {...planTile(wish.title, 'generic')} />}
            title={wish.title}
            titleLines={2}
            detail={`${wish.status === 'bought' ? 'Comprado' : 'Desistiu'}${wish.decidedOn === null ? '' : ` ${onDay(wish.decidedOn, plans.today)}`}. Toque para voltar.`}
            onPress={() => {
              back(wish)
            }}
            trailing={
              <Txt as="bodyMedium" tabular>
                {formatBRL(wish.amountCents)}
              </Txt>
            }
          />
        ))}
      </Group>
    </Section>
  )
}

/** O plano que mais perto está, no Início. */
export function NextPlan() {
  const { result } = usePlans()
  const router = useRouter()
  const plans = result?.ok === true ? result.value : null
  const ctx = usePlanText(plans)
  if (plans === null) return null
  const away = (item: PlanItem) => item.evaluation.scenarios.likely.monthsAway ?? 999
  const [first] = [...plans.items].sort((a, b) => away(a) - away(b))
  if (first === undefined) return null
  const verdict = verdictText(first.evaluation, ctx)
  return (
    <Section
      title="Seu próximo plano"
      onPress={() => {
        router.navigate('/planos')
      }}
    >
      <Group>
        <Row
          leading={<Tile {...planTile(first.wish.title, first.input.kind)} />}
          title={first.wish.title}
          detail={verdict.title}
          trailing={
            <Txt as="bodyMedium" tone="sub">
              {shortWhen(first.evaluation, plans.today)}
            </Txt>
          }
          chevron
          onPress={() => {
            router.push(`/plano/${first.wish.id}`)
          }}
        />
      </Group>
    </Section>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  gutter: { paddingHorizontal: space.gutter },
  head: { paddingHorizontal: space.gutter, gap: 2, marginBottom: 20 },
  stack: { paddingHorizontal: space.gutter, gap: space.gap },
  more: { marginTop: space.section },
  line: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  cardHead: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  art: { alignItems: 'center', paddingVertical: 16 },
  note: { marginTop: 18, paddingHorizontal: space.gutter },
})
