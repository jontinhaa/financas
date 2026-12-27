/** Fechamento: como o mês foi e três decisões de um toque para o próximo. */
import { saveGoal, undoFocus, undoGoal } from '@financas/app-data/closing/session/closingActions.ts'
import {
  closedMonthOf,
  loadClosing,
  type ClosingView,
} from '@financas/app-data/closing/session/closingData.ts'
import {
  LEDGER_ERROR_MESSAGES,
  type LedgerResult,
} from '@financas/app-data/ledger/domain/errors.ts'
import { useLedgerData, useLedgerGateway } from '@financas/app-data/ledger/session/useLedger.ts'
import { formatBRL } from '@financas/app-data/lib/format.ts'
import { useLoad } from '@financas/app-data/lib/useLoad.ts'
import {
  FOCUS_MAX_COUNT,
  monthName,
  spanText,
  sumCents,
  toLocalDate,
  type ClosingLine,
  type YearMonth,
} from '@financas/core'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useCallback, useRef, useState, type ReactNode } from 'react'
import { StyleSheet, View } from 'react-native'

import { color, space } from '../../theme/tokens.ts'
import {
  Button,
  Card,
  CompareBar,
  Empty,
  Group,
  LinkButton,
  Row,
  Section,
} from '../../ui/blocks.tsx'
import { Chip } from '../../ui/Chip.tsx'
import { Field } from '../../ui/Field.tsx'
import { haptic } from '../../ui/haptics.ts'
import { Calendar, Check, Minus, Plus } from '../../ui/icons.ts'
import { BigMoney } from '../../ui/Money.tsx'
import { MoneyField } from '../../ui/MoneyField.tsx'
import { Press } from '../../ui/Press.tsx'
import { PushScreen } from '../../ui/PushScreen.tsx'
import { ScreenSkeleton } from '../../ui/Skeleton.tsx'
import { SwitchRow } from '../../ui/SwitchRow.tsx'
import { useToast } from '../../ui/Toast.tsx'
import { Txt } from '../../ui/Txt.tsx'
import { capital, times } from '../panels/panelView.ts'
import { Failure } from '../session/Failure.tsx'

type Act = (
  work: () => Promise<LedgerResult<unknown>>,
  text: string,
  undo: () => Promise<LedgerResult<unknown>>,
) => void

export function ClosingScreen() {
  const params = useLocalSearchParams<{ mes?: string }>()
  const closed = closedMonthOf(params.mes ?? null, toLocalDate(new Date()))
  return (
    <PushScreen title={`Fechamento de ${monthName(closed)}`}>
      <Closing closed={closed} />
    </PushScreen>
  )
}

function Closing({ closed }: { closed: YearMonth }) {
  const gateway = useLedgerGateway()
  const { categories } = useLedgerData()
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  const running = useRef(false)
  const load = useCallback(
    () => loadClosing(gateway, { closed, categories, today: toLocalDate(new Date()) }),
    [gateway, closed, categories],
  )
  const { result, reload } = useLoad(`fechamento:${closed}`, load)
  if (result === null) return <ScreenSkeleton />
  if (!result.ok) return <Failure error={result.error} onRetry={reload} />
  const view = result.value

  const act: Act = (work, text, undo) => {
    if (running.current) return
    running.current = true
    setBusy(true)
    void work().then((done) => {
      running.current = false
      setBusy(false)
      if (!done.ok) {
        haptic.reject()
        toast({ tone: 'problem', text: LEDGER_ERROR_MESSAGES[done.error] })
        return
      }
      haptic.done()
      toast({
        text,
        undo: () => {
          void undo().then((undone) => {
            if (!undone.ok) toast({ tone: 'problem', text: LEDGER_ERROR_MESSAGES[undone.error] })
          })
        },
      })
    })
  }
  const nameOf = (id: string) => categories.find((c) => c.id === id)?.name ?? 'Uma categoria'
  if (!view.hasActivity) {
    return (
      <Section first>
        <Empty
          icon={Calendar}
          title={`${capital(monthName(closed))} não tem lançamentos`}
          text="Então não há o que fechar."
        />
      </Section>
    )
  }
  const shared = { view, nameOf, busy, act }
  return (
    <>
      <Reading view={view} nameOf={nameOf} />
      <Budgets {...shared} />
      <Leftover {...shared} />
      <Focus {...shared} />
    </>
  )
}

interface Decision {
  view: ClosingView
  nameOf: (id: string) => string
  busy: boolean
  act: Act
}

function Reading({ view, nameOf }: Pick<Decision, 'view' | 'nameOf'>) {
  const { closing } = view
  const span = spanText(view.averageMonths)
  const { plannedCents: planned, comparedSpentCents: compared } = closing
  const max = Math.max(planned ?? 0, compared, 1)
  const diff = planned === null ? 0 : sumCents([compared, -planned])
  return (
    <>
      <Section first>
        <Card>
          <View>
            <Txt as="subheadMedium" tone="sub">
              {closing.leftoverCents >= 0 ? 'Sobraram' : 'Faltaram'}
            </Txt>
            <BigMoney cents={Math.abs(closing.leftoverCents)} />
            <Txt as="footnote" tone="sub">
              Entraram {formatBRL(closing.incomeCents)} e saíram {formatBRL(closing.spentCents)}.
            </Txt>
          </View>
          {planned !== null && (
            <View style={styles.bars}>
              <CompareBar
                label={closing.planned === 'budget' ? 'Soma dos tetos' : 'Sua média'}
                value={formatBRL(planned)}
                share={planned / max}
                tint={color.trace}
              />
              <CompareBar
                label={closing.planned === 'budget' ? 'Gasto no que tem teto' : 'Gasto do mês'}
                value={formatBRL(compared)}
                share={compared / max}
                tint={diff > 0 ? color.warning : color.ink}
              />
            </View>
          )}
        </Card>
      </Section>
      <Lines title="Deu certo" lines={closing.wentWell} nameOf={nameOf} span={span} />
      <Lines
        title="Passou do teto"
        lines={closing.wentOff.filter((l) => l.reference === 'budget')}
        nameOf={nameOf}
        span={span}
      />
      <Lines
        title="Acima do costume"
        lines={closing.wentOff.filter((l) => l.reference !== 'budget')}
        nameOf={nameOf}
        span={span}
      />
    </>
  )
}

function Lines({
  title,
  lines,
  nameOf,
  span,
}: {
  title: string
  lines: readonly ClosingLine[]
  nameOf: (id: string) => string
  /** Os meses da média. */
  span: string
}) {
  if (lines.length === 0) return null
  return (
    <Section title={title}>
      <Group inset={16}>
        {lines.map((line) => (
          <Row
            key={line.categoryId}
            title={nameOf(line.categoryId)}
            detail={`${line.reference === 'budget' ? 'Teto de' : `Média de ${span}:`} ${formatBRL(line.referenceCents)}`}
            trailing={
              <View style={styles.right}>
                <Txt as="bodyMedium" tabular>
                  {formatBRL(line.spentCents)}
                </Txt>
                <Txt as="footnote" tabular tone={line.diffCents > 0 ? 'warning' : 'income'}>
                  {formatBRL(Math.abs(line.diffCents))} {line.diffCents > 0 ? 'acima' : 'abaixo'}
                </Txt>
              </View>
            }
          />
        ))}
      </Group>
    </Section>
  )
}

function Step({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Section title={title}>
      <Card>
        <View style={styles.step}>{children}</View>
      </Card>
    </Section>
  )
}

const Done = ({ children }: { children: ReactNode }) => (
  <View style={styles.done}>
    <Check size={20} color={color.income} strokeWidth={2.6} />
    <Txt style={styles.flex}>{children}</Txt>
  </View>
)

function Budgets({ view, nameOf, busy, act }: Decision) {
  const gateway = useLedgerGateway()
  const router = useRouter()
  const { budgetTarget: target, budgetSuggestions: items } = view
  const [off, setOff] = useState<ReadonlySet<string>>(new Set())
  const chosen = items.filter((i) => !off.has(i.categoryId))
  const title = `Tetos de ${monthName(target)}`
  if (items.length === 0) {
    return (
      <Step title={title}>
        <Txt>
          {view.closing.planned === 'budget'
            ? 'Os tetos já batem com o que você gasta. Nada para ajustar.'
            : 'Você ainda não tem tetos. Com eles, eu aviso antes de passar.'}
        </Txt>
        <Button
          kind="quiet"
          title="Abrir o orçamento"
          onPress={() => {
            router.push('/orcamento')
          }}
        />
      </Step>
    )
  }
  return (
    <Step title={title}>
      <Txt as="subhead" tone="sub">
        Pela média de {spanText(view.budgetMonths)}, arredondada para cima de R$ 10 em R$ 10.
        {target === view.target
          ? ''
          : ` ${capital(monthName(view.target))} já passou da metade, então vale para ${monthName(target)}.`}{' '}
        Desligue o que não quiser mudar.
      </Txt>
      {items.map((i) => (
        <SwitchRow
          key={i.categoryId}
          title={nameOf(i.categoryId)}
          detail={`De ${formatBRL(i.currentCents)} para ${formatBRL(i.suggestedCents)}. A média é ${formatBRL(i.averageCents)}`}
          value={!off.has(i.categoryId)}
          onChange={(on) => {
            setOff((old) => {
              const next = new Set(old)
              if (on) next.delete(i.categoryId)
              else next.add(i.categoryId)
              return next
            })
          }}
        />
      ))}
      <Button
        title={chosen.length === 1 ? 'Ajustar 1 teto' : `Ajustar ${String(chosen.length)} tetos`}
        disabled={busy || chosen.length === 0}
        onPress={() => {
          const write = (pick: (i: (typeof items)[number]) => number) => () =>
            gateway.setBudgets(
              target,
              chosen.map((i) => ({ categoryId: i.categoryId, plannedCents: pick(i) })),
            )
          act(
            write((i) => i.suggestedCents),
            'Tetos ajustados.',
            write((i) => i.currentCents),
          )
        }}
      />
    </Step>
  )
}

const NEW = 'nova'

function Leftover({ view, busy, act }: Decision) {
  const gateway = useLedgerGateway()
  const { target, allocation } = view
  const leftover = view.closing.leftoverCents
  const goals = view.goals.filter((g) => !g.archived)
  const [picked, setPicked] = useState(goals[0]?.id ?? NEW)
  const [name, setName] = useState('')
  const [cents, setCents] = useState(Math.max(leftover, 0))
  const [problem, setProblem] = useState<string | null>(null)
  if (leftover <= 0) return null
  if (allocation !== null) {
    const goal = view.goals.find((g) => g.id === allocation.goalId)
    return (
      <Step title="A sobra">
        <Done>
          {formatBRL(allocation.amountCents)} anotados em {goal?.name ?? 'uma meta'}.
        </Done>
        <LinkButton
          title="Desfazer"
          onPress={() => {
            act(
              () => undoGoal(gateway, target),
              'A sobra não está mais anotada.',
              () => gateway.setMonthGoal(allocation.goalId, target, allocation.amountCents),
            )
          }}
        />
      </Step>
    )
  }
  const label = picked === NEW ? name.trim() : (goals.find((g) => g.id === picked)?.name ?? '')
  return (
    <Step title="Para onde vai a sobra">
      <View style={styles.wrap}>
        {goals.map((g) => (
          <Chip
            key={g.id}
            title={g.name}
            selected={picked === g.id}
            onPress={() => {
              setPicked(g.id)
            }}
          />
        ))}
        <Chip
          title="Nova meta"
          selected={picked === NEW}
          onPress={() => {
            setPicked(NEW)
          }}
        />
      </View>
      {picked === NEW && (
        <Field
          label="Nome da meta"
          value={name}
          maxLength={40}
          placeholder="Reserva, viagem…"
          onChangeText={(text) => {
            setProblem(null)
            setName(text)
          }}
          {...(problem !== null && { error: problem })}
        />
      )}
      <MoneyField label="Quanto" cents={cents} onChange={setCents} />
      <Button
        title="Anotar na meta"
        disabled={busy || cents === 0}
        onPress={() => {
          if (label === '') {
            setProblem('Dê um nome para a meta.')
            return
          }
          act(
            () =>
              saveGoal(
                gateway,
                picked === NEW
                  ? { kind: 'new', name: label }
                  : { kind: 'existing', goalId: picked },
                target,
                cents,
              ),
            `${formatBRL(cents)} anotados em ${label}.`,
            () => undoGoal(gateway, target),
          )
        }}
      />
      <Txt as="footnote" tone="sub">
        É só uma anotação: o app não move dinheiro.
      </Txt>
    </Step>
  )
}

function Focus({ view, nameOf, busy, act }: Decision) {
  const gateway = useLedgerGateway()
  const { categories } = useLedgerData()
  const { target, focus, focusSuggestion } = view
  const options = categories.filter(
    (c) => c.kind === 'expense' && c.parentId === null && c.archivedAt === null,
  )
  const [picked, setPicked] = useState(focusSuggestion?.categoryId ?? options[0]?.id ?? '')
  const [count, setCount] = useState(focusSuggestion?.maxCount ?? 4)
  const month = monthName(target)
  if (options.length === 0) return null
  if (focus !== null) {
    return (
      <Step title={`Foco de ${month}`}>
        <Done>
          {nameOf(focus.categoryId)}, no máximo {times(focus.maxCount)}.
        </Done>
        <LinkButton
          title="Desfazer"
          onPress={() => {
            act(
              () => undoFocus(gateway, target),
              'O mês ficou sem foco.',
              () => gateway.setMonthFocus(target, focus.categoryId, focus.maxCount),
            )
          }}
        />
      </Step>
    )
  }
  const last = view.lastCounts.get(picked) ?? 0
  return (
    <Step title={`Um foco para ${month}`}>
      <View style={styles.wrap}>
        {options.map((c) => (
          <Chip
            key={c.id}
            title={c.name}
            selected={picked === c.id}
            onPress={() => {
              const before = view.lastCounts.get(c.id) ?? 0
              setPicked(c.id)
              if (before > 0) setCount(Math.max(1, before - 2))
            }}
          />
        ))}
      </View>
      <View style={styles.counter}>
        <Counter
          icon="less"
          disabled={count <= 1}
          onPress={() => {
            setCount((c) => c - 1)
          }}
        />
        <View style={styles.count} accessible accessibilityLiveRegion="polite">
          <Txt as="number" tabular align="center">
            {count}
          </Txt>
          <Txt as="footnote" tone="sub" align="center">
            {count === 1 ? 'vez no mês, no máximo' : 'vezes no mês, no máximo'}
          </Txt>
        </View>
        <Counter
          icon="more"
          disabled={count >= FOCUS_MAX_COUNT}
          onPress={() => {
            setCount((c) => c + 1)
          }}
        />
      </View>
      {last > 0 && (
        <Txt as="footnote" tone="sub" align="center">
          Em {monthName(view.closed)} foram {times(last)}.
        </Txt>
      )}
      <Button
        title="Combinar este foco"
        disabled={busy || picked === ''}
        onPress={() => {
          act(
            () => gateway.setMonthFocus(target, picked, count),
            `Combinado: ${nameOf(picked)}, no máximo ${times(count)}.`,
            () => undoFocus(gateway, target),
          )
        }}
      />
    </Step>
  )
}

function Counter({
  icon,
  disabled,
  onPress,
}: {
  icon: 'less' | 'more'
  disabled: boolean
  onPress: () => void
}) {
  const Icon = icon === 'less' ? Minus : Plus
  return (
    <Press
      style={styles.counterButton}
      disabled={disabled}
      accessibilityState={{ disabled }}
      accessibilityLabel={icon === 'less' ? 'Uma vez a menos' : 'Uma vez a mais'}
      onPress={() => {
        haptic.tick()
        onPress()
      }}
    >
      <Icon size={22} color={disabled ? color.faint : color.ink} strokeWidth={2.4} />
    </Press>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  bars: { gap: 14, marginTop: 6 },
  right: { alignItems: 'flex-end' },
  step: { gap: 14 },
  done: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  counter: { flexDirection: 'row', alignItems: 'center', gap: space.gap },
  count: { flex: 1 },
  counterButton: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: color.fill,
    alignItems: 'center',
    justifyContent: 'center',
  },
})
