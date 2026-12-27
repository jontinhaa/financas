import { useLedgerData, useLedgerGateway } from '@financas/app-data/ledger/session/useLedger.ts'
import type { Transaction } from '@financas/app-data/ledger/domain/types.ts'
import { formatBRL } from '@financas/app-data/lib/format.ts'
import { useLoad } from '@financas/app-data/lib/useLoad.ts'
import {
  currentMonth,
  monthName,
  sumCents,
  toFlows,
  totalsOf,
  toLocalDate,
  type YearMonth,
} from '@financas/core'
import { useRouter } from 'expo-router'
import { useCallback, useState } from 'react'
import { StyleSheet, View } from 'react-native'

import { chart, color, space } from '../../theme/tokens.ts'
import { Empty, Group, Row, Tile } from '../../ui/blocks.tsx'
import { Inbox, List, Search } from '../../ui/icons.ts'
import { MonthSwitch } from '../../ui/MonthSwitch.tsx'
import { Press } from '../../ui/Press.tsx'
import { Skeleton } from '../../ui/Skeleton.tsx'
import { TabScreen } from '../../ui/shell.tsx'
import { Txt } from '../../ui/Txt.tsx'
import { useLargeText } from '../../ui/useLargeText.ts'
import { useToCheck } from '../review/useToCheck.ts'
import { Failure } from '../session/Failure.tsx'
import { SyncNote } from '../sync/SyncNote.tsx'
import { DayList } from './DayList.tsx'

export function LedgerScreen() {
  const router = useRouter()
  const [month, setMonth] = useState<YearMonth>(() => currentMonth(new Date()))
  const large = useLargeText()
  // Com letra grande, o topo encolhe para sobrar tela: o que se quer ver é a lista.
  if (large) {
    return (
      <TabScreen title="Lançamentos">
        <SyncNote />
        <View style={styles.compact}>
          <Press
            style={styles.round}
            accessibilityRole="search"
            accessibilityLabel="Buscar em todos os meses"
            onPress={() => {
              router.push('/busca')
            }}
          >
            <Search size={22} color={color.ink} />
          </Press>
          <View style={styles.flex}>
            <MonthSwitch month={month} onChange={setMonth} future short />
          </View>
        </View>
        <Month month={month} />
        <ToReview />
      </TabScreen>
    )
  }
  return (
    <TabScreen title="Lançamentos">
      <SyncNote />
      <Press
        scaleTo={0.98}
        style={styles.search}
        accessibilityRole="search"
        accessibilityLabel="Buscar em todos os meses"
        onPress={() => {
          router.push('/busca')
        }}
      >
        <Search size={20} color={color.sub} />
        <Txt tone="sub" numberOfLines={1} style={styles.searchText}>
          Buscar em todos os meses
        </Txt>
      </Press>
      <ToReview />
      <MonthSwitch month={month} onChange={setMonth} future />
      <Month month={month} />
    </TabScreen>
  )
}

/** Só aparece com algo esperando a pessoa conferir. */
function ToReview() {
  const router = useRouter()
  const waiting = useToCheck()
  if (waiting === null) return null
  return (
    <View style={styles.review}>
      <Group>
        <Row
          leading={<Tile icon={Inbox} tint={chart[0]} />}
          title={waiting.title}
          detail={waiting.detail}
          chevron
          onPress={() => {
            router.push('/revisar')
          }}
        />
      </Group>
    </View>
  )
}

function Month({ month }: { month: YearMonth }) {
  const gateway = useLedgerGateway()
  const { status } = useLedgerData()
  const load = useCallback(() => gateway.listMonthTransactions(month), [gateway, month])
  const { result, reload } = useLoad(`mes:${month}`, load)

  if (result === null || status === 'loading') return <Loading />
  if (!result.ok) {
    return (
      <View style={styles.first}>
        <Failure error={result.error} onRetry={reload} />
      </View>
    )
  }
  if (result.value.length === 0) {
    return (
      <View style={[styles.first, styles.gutter]}>
        <Empty
          icon={List}
          title={`Nada em ${monthName(month)}`}
          text="Toque no + para lançar, ou importe o extrato em Contas."
        />
      </View>
    )
  }
  return (
    <>
      <MonthTotals rows={result.value} />
      <DayList rows={result.value} today={toLocalDate(new Date())} />
    </>
  )
}

/** Entrou, saiu e sobrou: os mesmos números do Início e dos Painéis (ADR 0055). */
function MonthTotals({ rows }: { rows: readonly Transaction[] }) {
  const gateway = useLedgerGateway()
  const large = useLargeText()
  const load = useCallback(() => gateway.listReimbursements(), [gateway])
  const { result } = useLoad('mes:reembolsos', load)
  const { categories } = useLedgerData()
  const shared = result?.ok === true ? result.value : []
  const kinds = new Map(categories.map((c) => [c.id, c.kind]))
  const { incomeCents, spentCents } = totalsOf(toFlows(rows, kinds, shared))
  const netCents = sumCents([incomeCents, -spentCents])
  // O que ela pagou por outros saiu da conta, mas não é gasto dela: numa linha à parte.
  const here = new Set(rows.map((t) => t.id))
  const sharedCents = sumCents(
    shared.filter((r) => here.has(r.expenseTransactionId)).map((r) => r.amountCents),
  )
  const lines = [
    ['Entrou', incomeCents, 'ink'],
    ['Saiu', spentCents, 'ink'],
    [
      netCents < 0 ? 'Faltou' : 'Sobrou',
      Math.abs(netCents),
      netCents < 0 ? 'expenseText' : 'income',
    ],
  ] as const
  if (large) {
    // Um por linha, com o valor no tamanho do nome: em três colunas o dinheiro é que encolhia.
    return (
      <View style={styles.tall}>
        {lines.map(([name, cents, tone]) => (
          <View key={name} style={styles.line} accessible>
            <Txt as="subhead" tone="sub" style={styles.flex}>
              {name}
            </Txt>
            <Txt as="subheadMedium" tone={tone} tabular>
              {formatBRL(cents)}
            </Txt>
          </View>
        ))}
        {sharedCents > 0 && (
          <Txt as="footnote" tone="sub">
            {sharedText(sharedCents)}
          </Txt>
        )}
      </View>
    )
  }
  return (
    <>
      <View style={styles.totals}>
        {lines.map(([name, cents, tone]) => (
          <View key={name} style={styles.totalItem} accessible>
            <Txt as="caption" tone="sub">
              {name}
            </Txt>
            <Txt as="subheadMedium" tone={tone} tabular numberOfLines={1} adjustsFontSizeToFit>
              {formatBRL(cents)}
            </Txt>
          </View>
        ))}
      </View>
      {sharedCents > 0 && (
        <Txt as="footnote" tone="sub" style={styles.shared}>
          {sharedText(sharedCents)}
        </Txt>
      )}
    </>
  )
}

const sharedText = (cents: number) =>
  `Adiantado para outros: ${formatBRL(cents)}. Vão te devolver, então não conta como gasto seu.`

function Loading() {
  return (
    <View
      style={[styles.first, styles.gutter, styles.loading]}
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel="Carregando"
    >
      <Skeleton width={120} height={18} />
      <Skeleton height={192} round={26} />
      <Skeleton width={120} height={18} />
      <Skeleton height={128} round={26} />
    </View>
  )
}

const styles = StyleSheet.create({
  first: { marginTop: 22 },
  gutter: { paddingHorizontal: space.gutter },
  loading: { gap: 12 },
  search: {
    marginHorizontal: space.gutter,
    marginBottom: 12,
    minHeight: space.touch,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 16,
    borderRadius: 24,
    backgroundColor: color.muted,
  },
  searchText: { flex: 1 },
  flex: { flex: 1 },
  compact: { flexDirection: 'row', alignItems: 'center', paddingLeft: space.gutter },
  round: {
    width: space.touch,
    height: space.touch,
    marginRight: 8 - space.gutter,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: color.muted,
  },
  tall: { marginTop: 12, paddingHorizontal: space.gutter, gap: 2 },
  line: { flexDirection: 'row', alignItems: 'baseline', gap: 12 },
  totals: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 14,
    paddingHorizontal: space.gutter,
  },
  shared: { marginTop: 8, paddingHorizontal: space.gutter },
  totalItem: { flex: 1, gap: 1 },
  review: { paddingHorizontal: space.gutter, marginBottom: 12 },
})
