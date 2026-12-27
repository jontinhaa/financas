/** Orçamento: quanto cada categoria já usou do teto, e quanto ainda cabe. */
import { useMonthDashboard } from '@financas/app-data/dashboard/session/useMonthDashboard.ts'
import type { Dashboard } from '@financas/app-data/dashboard/domain/buildDashboard.ts'
import { buildCategoryTree } from '@financas/app-data/ledger/domain/categoryTree.ts'
import { LEDGER_ERROR_MESSAGES } from '@financas/app-data/ledger/domain/errors.ts'
import type { Category } from '@financas/app-data/ledger/domain/types.ts'
import { useLedgerData, useLedgerGateway } from '@financas/app-data/ledger/session/useLedger.ts'
import { formatBRL } from '@financas/app-data/lib/format.ts'
import {
  BUDGET_ROUNDING_CENTS,
  currentMonth,
  lastDayOf,
  monthName,
  spanText,
  sumCents,
  type Cents,
  type LocalDate,
  type YearMonth,
} from '@financas/core'
import { useMemo, useState } from 'react'
import { StyleSheet, View } from 'react-native'

import { color, radius, space } from '../../theme/tokens.ts'
import {
  Button,
  Card,
  CompareBar,
  Empty,
  Group,
  LinkButton,
  Row,
  Section,
  Tile,
} from '../../ui/blocks.tsx'
import { Chip } from '../../ui/Chip.tsx'
import { haptic } from '../../ui/haptics.ts'
import { Target } from '../../ui/icons.ts'
import { AmountDisplay, Keypad } from '../../ui/Keypad.tsx'
import { BigMoney } from '../../ui/Money.tsx'
import { MonthSwitch } from '../../ui/MonthSwitch.tsx'
import { Press } from '../../ui/Press.tsx'
import { PushScreen } from '../../ui/PushScreen.tsx'
import { useSheet } from '../../ui/Sheet.tsx'
import { ScreenSkeleton } from '../../ui/Skeleton.tsx'
import { useToast } from '../../ui/Toast.tsx'
import { Txt } from '../../ui/Txt.tsx'
import { lookOf } from '../ledger/categoryLook.ts'
import { Failure } from '../session/Failure.tsx'

export function BudgetScreen() {
  const [month, setMonth] = useState<YearMonth>(() => currentMonth(new Date()))
  const [version, setVersion] = useState(0)
  const state = useMonthDashboard(month, version)
  return (
    <PushScreen title="Orçamento">
      <MonthSwitch month={month} onChange={setMonth} future />
      {state.status === 'loading' && <ScreenSkeleton />}
      {state.status === 'error' && (
        <Failure
          error={state.error}
          onRetry={() => {
            setVersion((v) => v + 1)
          }}
        />
      )}
      {state.status === 'ready' && (
        <Ready dashboard={state.dashboard} month={month} today={state.today} />
      )}
    </PushScreen>
  )
}

const TINTS = { ok: color.ink, warning: color.warning, over: color.expense } as const

function Ready({
  dashboard,
  month,
  today,
}: {
  dashboard: Dashboard
  month: YearMonth
  today: LocalDate
}) {
  const { categories } = useLedgerData()
  const sheet = useSheet()
  const { budgets, comparison } = dashboard
  const planned = new Set(budgets.map((b) => b.item.categoryId))
  const history = useMemo(
    () => new Map(comparison.map((c) => [c.item.categoryId, c.item])),
    [comparison],
  )
  const span = spanText(dashboard.averageMonths)
  const parents = new Map(categories.map((c) => [c.id, c.parentId]))
  // A filha com teto dentro da mãe com teto não conta duas vezes no total.
  const top = budgets.filter((b) => !planned.has(parents.get(b.item.categoryId) ?? ''))
  const total = sumCents(top.map((b) => b.item.plannedCents))
  const spent = sumCents(top.map((b) => b.item.spentCents))
  const left = sumCents([total, -spent])
  const without = buildCategoryTree(
    categories.filter((c) => c.archivedAt === null),
    'expense',
  )
    .flatMap(({ category, children }) => [category, ...children])
    .filter((c) => !planned.has(c.id))
  const isNow = month === currentMonth(new Date())
  const daysLeft = isNow ? lastDayOf(month) - Number(today.slice(8, 10)) + 1 : 0
  const edit = (category: Category, cents: Cents) => {
    sheet.open({
      title: category.name,
      bare: true,
      body: (
        <BudgetForm
          category={category}
          month={month}
          currentCents={cents}
          averageCents={history.get(category.id)?.averageCents ?? 0}
        />
      ),
    })
  }
  return (
    <>
      {budgets.length === 0 ? (
        <Section>
          <Empty
            icon={Target}
            title="Nenhum teto ainda"
            text="Escolha uma categoria aqui embaixo e diga até quanto quer gastar. Eu aviso em 80% e quando passar."
          />
        </Section>
      ) : (
        <Section>
          <Card>
            <View>
              <Txt as="subheadMedium" tone="sub">
                {left >= 0
                  ? `Ainda cabe em ${monthName(month)}`
                  : `Passou do plano em ${monthName(month)}`}
              </Txt>
              <BigMoney cents={Math.abs(left)} />
              <Txt as="footnote" tone="sub">
                {formatBRL(spent)} de {formatBRL(total)}
                {left > 0 &&
                  daysLeft > 1 &&
                  `. São ${formatBRL(Math.floor(left / daysLeft))} por dia, só no que tem teto`}
              </Txt>
            </View>
          </Card>
        </Section>
      )}
      {budgets.length > 0 && (
        <Section title="Com teto">
          <View style={styles.stack}>
            {budgets.map(({ item, name }) => {
              const category = categories.find((c) => c.id === item.categoryId)
              return (
                <Press
                  key={item.categoryId}
                  scaleTo={0.98}
                  style={styles.card}
                  accessibilityLabel={`${name}: ${formatBRL(item.spentCents)} de ${formatBRL(item.plannedCents)}, ${String(item.percent)}%. Mudar o teto`}
                  onPress={() => {
                    if (category !== undefined) edit(category, item.plannedCents)
                  }}
                >
                  <CompareBar
                    label={name}
                    value={`${formatBRL(item.spentCents)} de ${formatBRL(item.plannedCents)}`}
                    share={Math.min(item.spentCents / item.plannedCents, 1)}
                    track
                    strong
                    tint={TINTS[item.level]}
                  />
                  <Txt
                    as="footnote"
                    tone={
                      item.level === 'over'
                        ? 'expenseText'
                        : item.level === 'warning'
                          ? 'warning'
                          : 'sub'
                    }
                  >
                    {item.leftCents >= 0
                      ? `Ainda cabem ${formatBRL(item.leftCents)}`
                      : `Passou ${formatBRL(-item.leftCents)}`}
                  </Txt>
                </Press>
              )
            })}
          </View>
        </Section>
      )}
      {without.length > 0 && (
        <Section title="Sem teto">
          <Group>
            {without.map((category) => {
              const look = lookOf(category)
              const known = history.get(category.id)
              return (
                <Row
                  key={category.id}
                  leading={<Tile icon={look.icon} tint={look.tint} />}
                  title={category.name}
                  detail={
                    known === undefined || known.averageCents === 0
                      ? 'Toque para criar um teto'
                      : `Média de ${span}: ${formatBRL(known.averageCents)}`
                  }
                  chevron
                  onPress={() => {
                    edit(category, 0)
                  }}
                />
              )
            })}
          </Group>
        </Section>
      )}
    </>
  )
}

const roundUp = (cents: Cents) => Math.ceil(cents / BUDGET_ROUNDING_CENTS) * BUDGET_ROUNDING_CENTS

function BudgetForm({
  category,
  month,
  currentCents,
  averageCents,
}: {
  category: Category
  month: YearMonth
  currentCents: Cents
  averageCents: Cents
}) {
  const gateway = useLedgerGateway()
  const { close } = useSheet()
  const toast = useToast()
  const [cents, setCents] = useState(currentCents)
  const [saving, setSaving] = useState(false)
  const name = monthName(month)
  const store = async (next: Cents) => {
    if (saving) return
    setSaving(true)
    const saved = await gateway.setBudget(category.id, month, next)
    setSaving(false)
    if (!saved.ok) {
      haptic.reject()
      toast({ tone: 'problem', text: LEDGER_ERROR_MESSAGES[saved.error] })
      return
    }
    haptic.done()
    close()
    toast({
      text:
        next === 0
          ? `${category.name} ficou sem teto a partir de ${name}.`
          : `${category.name}: até ${formatBRL(next)} a partir de ${name}.`,
      undo: () => void gateway.setBudget(category.id, month, currentCents),
    })
  }
  const quick = [
    { name: 'O de sempre', cents: roundUp(averageCents) },
    { name: '10% a menos', cents: roundUp(averageCents * 0.9) },
  ].filter((q, i, all) => q.cents > 0 && (i === 0 || q.cents !== all[0]?.cents))
  return (
    <View style={styles.form}>
      <AmountDisplay cents={cents} />
      {averageCents > 0 && (
        <View style={styles.quick}>
          {quick.map((q) => (
            <Chip
              key={q.name}
              title={`${q.name}: ${formatBRL(q.cents)}`}
              onPress={() => {
                haptic.tick()
                setCents(q.cents)
              }}
            />
          ))}
        </View>
      )}
      <View style={styles.gutter}>
        <Keypad cents={cents} onChange={setCents} />
      </View>
      <View style={styles.footer}>
        <Txt as="footnote" tone="sub" align="center">
          Vale de {name} em diante, até você mudar.
        </Txt>
        <Button
          title={saving ? 'Salvando…' : 'Guardar o teto'}
          disabled={saving || cents === 0 || cents === currentCents}
          onPress={() => void store(cents)}
        />
        {currentCents > 0 && <LinkButton title="Tirar o teto" onPress={() => void store(0)} />}
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  gutter: { paddingHorizontal: space.gutter },
  stack: { gap: space.gap },
  card: {
    backgroundColor: color.card,
    borderRadius: radius.card,
    padding: 16,
    paddingTop: 6,
    gap: 8,
  },
  form: { gap: 12, flexShrink: 1 },
  quick: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: space.gutter,
  },
  footer: { gap: 8, paddingHorizontal: space.gutter },
})
