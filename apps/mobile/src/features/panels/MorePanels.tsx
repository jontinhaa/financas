/** O resto dos painéis: uma linha com o número de cada um, e o detalhe na folha. */
import {
  achievements,
  biggestPayment,
  categoryRanking,
  feesAndInterest,
  heaviestMonths,
  installmentCommitments,
  monthlyAverages,
  monthOf,
  monthProjection,
  monthVsPrevious,
  noVariableStreak,
  records,
  salaryDuration,
  sameMonthLastYear,
  subscriptionChanges,
  weekendVsWeekday,
} from '@financas/core'
import { formatBRL } from '@financas/app-data/lib/format.ts'
import type { LucideIcon } from 'lucide-react-native'
import { useEffect, useMemo, type ComponentType } from 'react'

import { chart, color } from '../../theme/tokens.ts'
import { Group, Row, Section, Tile } from '../../ui/blocks.tsx'
import {
  ArrowLeftRight,
  Banknote,
  Calendar,
  CreditCard,
  Flag,
  Landmark,
  PiggyBank,
  Repeat,
  SlidersHorizontal,
  Sparkles,
  Store,
  Target,
  TrendingUp,
  TriangleAlert,
  Wallet,
} from '../../ui/icons.ts'
import { useSheet } from '../../ui/Sheet.tsx'
import { useToast } from '../../ui/Toast.tsx'
import { Txt } from '../../ui/Txt.tsx'
import {
  Achievements,
  Averages,
  Changes,
  Fees,
  Installments,
  LastYear,
  Months,
  Payment,
  Projection,
  Records,
  Salary,
  Saved,
  SettingsForm,
  Streak,
  Subscriptions,
  Visits,
  VsLastMonth,
  Weekend,
} from './panelDetails.tsx'
import type { PanelProps } from './PanelsScreen.tsx'
import { days, monthText } from './panelView.ts'

interface Item {
  /** O id do catálogo: o Financin abre o painel por ele. */
  id: string
  icon: LucideIcon
  tint: string
  title: string
  /** O número da linha; null = ainda não há dado e a linha não aparece. */
  value: (p: PanelProps) => string | null
  Body: ComponentType<PanelProps>
}

const more = (cents: number) => `${cents > 0 ? '+' : '−'}${formatBRL(Math.abs(cents))}`

const AHEAD: readonly Item[] = [
  {
    id: 'projecao-do-mes',
    icon: TrendingUp,
    tint: chart[0],
    title: 'Como o mês deve fechar',
    value: ({ input }) => {
      const p = monthProjection(input)
      return p.projectedCents > 0 ? formatBRL(p.projectedCents) : null
    },
    Body: Projection,
  },
  {
    id: 'parcelas-comprometidas',
    icon: CreditCard,
    tint: chart[5],
    title: 'Parcelas por cair',
    value: ({ input }) => {
      const p = installmentCommitments(input)
      return p.totalCents > 0 ? formatBRL(p.totalCents) : null
    },
    Body: Installments,
  },
  {
    id: 'salario-dura',
    icon: Wallet,
    tint: chart[2],
    title: 'Quanto o salário dura',
    value: ({ input }) => {
      const s = salaryDuration(input)
      return s.lastSalary === null ? null : s.days === null ? 'Ainda rendendo' : days(s.days)
    },
    Body: Salary,
  },
  {
    id: 'assinaturas-mudaram',
    icon: Repeat,
    tint: chart[5],
    title: 'Assinaturas que mudaram',
    value: ({ input }) => {
      const s = subscriptionChanges(input)
      const count = s.added.length + s.priceUp.length + s.priceDown.length
      return count === 0 ? null : String(count)
    },
    Body: Subscriptions,
  },
]

const COMPARE: readonly Item[] = [
  {
    id: 'ranking-categorias',
    icon: ArrowLeftRight,
    tint: chart[1],
    title: 'O que subiu e o que caiu',
    value: ({ input, period }) => {
      const r = categoryRanking(input, period)
      return r.items.some((i) => i.diffCents !== 0) ? '' : null
    },
    Body: Changes,
  },
  {
    id: 'comparacao-mes-passado',
    icon: Calendar,
    tint: chart[0],
    title: 'Contra o mês passado',
    value: ({ input }) => {
      const c = monthVsPrevious(input, monthOf(input.today))
      return c.previousTotalCents === 0 ? null : more(c.totalCents - c.previousTotalCents)
    },
    Body: VsLastMonth,
  },
  {
    id: 'mesmo-mes-ano-passado',
    icon: Calendar,
    tint: chart[3],
    title: 'Contra o ano passado',
    value: ({ input }) => {
      const s = sameMonthLastYear(input, monthOf(input.today))
      return s.lastYearTotalCents === 0 ? null : more(s.totalCents - s.lastYearTotalCents)
    },
    Body: LastYear,
  },
  {
    id: 'meses-mais-pesados',
    icon: Flag,
    tint: chart[1],
    title: 'O mês mais pesado',
    value: ({ input, period }) => {
      const months = heaviestMonths(input, period).filter((m) => m.cents > 0)
      const [top] = months
      return top === undefined || months.length < 2 ? null : monthText(top.month, input.today)
    },
    Body: Months,
  },
  {
    id: 'maior-pagamento',
    icon: Banknote,
    tint: chart[5],
    title: 'Maior pagamento',
    value: ({ input, period }) => {
      const paid = biggestPayment(input, period)
      return paid === null ? null : formatBRL(paid.cents)
    },
    Body: Payment,
  },
  {
    id: 'medias-mensais',
    icon: Landmark,
    tint: chart[7],
    title: 'Saldo no fim do mês',
    value: ({ input }) => {
      const m = monthlyAverages(input, 6)
      return m.months === 0 ? null : formatBRL(m.bankEndBalanceAverageCents)
    },
    Body: Averages,
  },
  {
    id: 'fim-de-semana',
    icon: Sparkles,
    tint: chart[4],
    title: 'Fim de semana',
    value: ({ input, period }) => {
      const w = weekendVsWeekday(input, period)
      return w.weekendDays === 0 || w.weekendDailyAverageCents === 0
        ? null
        : `${formatBRL(w.weekendDailyAverageCents)} por dia`
    },
    Body: Weekend,
  },
]

const HABITS: readonly Item[] = [
  {
    id: 'juros-e-tarifas',
    icon: TriangleAlert,
    tint: color.warning,
    title: 'Juros e tarifas',
    value: ({ input, period }) => formatBRL(feesAndInterest(input, period).totalCents),
    Body: Fees,
  },
  {
    id: 'se-tivesse-guardado',
    icon: PiggyBank,
    tint: chart[4],
    title: 'Se eu tivesse guardado',
    value: ({ input, period }) => (categoryRanking(input, period).totalCents > 0 ? '' : null),
    Body: Saved,
  },
  {
    id: 'primeira-e-ultima',
    icon: Store,
    tint: chart[6],
    title: 'Desde quando compro em…',
    value: ({ input }) => (input.firstActivity === null ? null : ''),
    Body: Visits,
  },
  {
    id: 'sequencia-sem-gastar',
    icon: Target,
    tint: chart[2],
    title: 'Dias sem gasto por fora',
    value: ({ input }) => {
      const s = noVariableStreak(input)
      return s.bestDays === 0 && s.currentDays === 0 ? null : days(s.currentDays)
    },
    Body: Streak,
  },
  {
    id: 'recordes',
    icon: Flag,
    tint: chart[3],
    title: 'Recordes',
    value: ({ input }) => {
      const r = records(input)
      return r.biggestDay === null ? null : ''
    },
    Body: Records,
  },
  {
    id: 'conquistas',
    icon: Sparkles,
    tint: chart[2],
    title: 'Conquistas',
    value: ({ input }) => {
      const list = achievements(input)
      return `${String(list.filter((a) => a.unlockedOn !== null).length)} de ${String(list.length)}`
    },
    Body: Achievements,
  },
]

export function MorePanels({
  ask,
  onShown,
  ...props
}: PanelProps & { ask: string | null; onShown: () => void }) {
  const sheet = useSheet()
  const toast = useToast()
  const { open } = sheet
  const { input, preset, period } = props
  useEffect(() => {
    // Veio da lupa ou do Financin pedindo um painel: abre uma vez só.
    const item = [...AHEAD, ...COMPARE, ...HABITS].find((i) => i.id === ask)
    if (item === undefined) return
    onShown()
    if (item.value({ input, preset, period }) === null) {
      toast({ text: `${item.title}: ainda faltam lançamentos para mostrar.` })
      return
    }
    open({ title: item.title, body: <item.Body input={input} preset={preset} period={period} /> })
  }, [ask, onShown, open, toast, input, preset, period])
  return (
    <>
      <List title="O que vem" items={AHEAD} {...props} />
      <List title="Comparar" items={COMPARE} {...props} />
      <List title="Hábitos" items={HABITS} {...props} />
      <Section>
        <Group>
          <Row
            leading={<Tile icon={SlidersHorizontal} tint={color.sub} />}
            title="Ajustar os painéis"
            detail="Gastinho, rendimento e o que conta como salário"
            chevron
            onPress={() => {
              sheet.open({
                title: 'Ajustar os painéis',
                body: <SettingsForm input={props.input} />,
              })
            }}
          />
        </Group>
      </Section>
    </>
  )
}

function List({ title, items, ...props }: PanelProps & { title: string; items: readonly Item[] }) {
  const sheet = useSheet()
  const { input, preset, period } = props
  const shown = useMemo(
    () =>
      items.flatMap((item) => {
        const value = item.value({ input, preset, period })
        return value === null ? [] : [{ item, value }]
      }),
    [items, input, preset, period],
  )
  if (shown.length === 0) return null
  return (
    <Section title={title}>
      <Group>
        {shown.map(({ item, value }) => (
          <Row
            key={item.id}
            leading={<Tile icon={item.icon} tint={item.tint} />}
            title={item.title}
            titleLines={2}
            chevron
            {...(value !== '' && {
              trailing: (
                <Txt as="subhead" tone="sub" tabular>
                  {value}
                </Txt>
              ),
            })}
            onPress={() => {
              sheet.open({ title: item.title, body: <item.Body {...props} /> })
            }}
          />
        ))}
      </Group>
    </Section>
  )
}
