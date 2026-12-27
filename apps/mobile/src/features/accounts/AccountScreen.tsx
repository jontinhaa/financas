/** Uma conta: a fatura, se for cartão; o saldo e os lançamentos, se não for. */
import { statementTitle, STATUS_LABELS } from '@financas/app-data/card/domain/cardText.ts'
import {
  cardBalance,
  isCardAccount,
  statementInput,
  useCardEntries,
  type CardAccount,
} from '@financas/app-data/card/session/useCardEntries.ts'
import type { Account, Transaction } from '@financas/app-data/ledger/domain/types.ts'
import {
  useBalances,
  useLedgerData,
  useLedgerGateway,
} from '@financas/app-data/ledger/session/useLedger.ts'
import { formatBRL } from '@financas/app-data/lib/format.ts'
import { useLoad } from '@financas/app-data/lib/useLoad.ts'
import {
  cardLimit,
  currentStatement,
  shiftMonth,
  statementFor,
  statementOf,
  toLocalDate,
  type YearMonth,
} from '@financas/core'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useCallback, useState } from 'react'
import { StyleSheet, View } from 'react-native'

import { chart, color, space } from '../../theme/tokens.ts'
import { Button, LinkButton, Card, CompareBar, Section } from '../../ui/blocks.tsx'
import { ChevronLeft, ChevronRight } from '../../ui/icons.ts'
import { BigMoney } from '../../ui/Money.tsx'
import { Press } from '../../ui/Press.tsx'
import { PushScreen } from '../../ui/PushScreen.tsx'
import { useSheet } from '../../ui/Sheet.tsx'
import { Skeleton } from '../../ui/Skeleton.tsx'
import { Txt } from '../../ui/Txt.tsx'
import { DayList } from '../ledger/DayList.tsx'
import { Failure } from '../session/Failure.tsx'
import { AccountForm } from './AccountForm.tsx'
import { PayForm } from './PayForm.tsx'
import { statementLine } from './statementLine.ts'

export function AccountScreen() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const { accounts, status } = useLedgerData()
  const account = accounts.find((a) => a.id === id)
  return (
    <PushScreen title={account?.name ?? 'Conta'}>
      {status === 'loading' ? (
        <Loading />
      ) : account === undefined ? (
        <View style={styles.gutter}>
          <Card>
            <Txt>Essa conta não existe mais.</Txt>
          </Card>
        </View>
      ) : isCardAccount(account) ? (
        <Statement key={account.id} card={account} />
      ) : (
        <Plain account={account} />
      )}
    </PushScreen>
  )
}

function EditButton({ account }: { account: Account }) {
  const sheet = useSheet()
  const router = useRouter()
  return (
    <LinkButton
      title="Editar conta"
      onPress={() => {
        sheet.open({
          title: 'Editar conta',
          body: (
            <AccountForm
              editing={account}
              onArchived={() => {
                router.back()
              }}
            />
          ),
        })
      }}
    />
  )
}

/** Quantos lançamentos a tela da conta mostra; o resto está na busca. */
const PAGE = 60

function Plain({ account }: { account: Account }) {
  const gateway = useLedgerGateway()
  const balances = useBalances()
  const today = toLocalDate(new Date())
  const load = useCallback(
    () => gateway.listAccountTransactions([account.id]),
    [gateway, account.id],
  )
  const { result, reload } = useLoad(`conta:${account.id}`, load)
  const [limit, setLimit] = useState(PAGE)
  if (result === null || balances.status === 'loading') return <Loading />
  if (!result.ok) return <Failure error={result.error} onRetry={reload} />
  const rows = newestFirst(result.value)
  return (
    <>
      <View style={styles.top}>
        <Txt as="subhead" tone="sub">
          Saldo de hoje
        </Txt>
        <BigMoney
          cents={balances.status === 'ready' ? (balances.byAccount.get(account.id) ?? 0) : 0}
          as="heroSmall"
        />
      </View>
      <View style={[styles.gutter, styles.after]}>
        <EditButton account={account} />
      </View>
      {rows.length === 0 ? (
        <View style={[styles.gutter, styles.after]}>
          <Txt tone="sub" align="center">
            Nenhum lançamento nesta conta ainda.
          </Txt>
        </View>
      ) : (
        <DayList rows={rows.slice(0, limit)} today={today} />
      )}
      {rows.length > limit && (
        <View style={[styles.gutter, styles.after]}>
          <Button
            title="Mostrar mais antigos"
            kind="quiet"
            onPress={() => {
              setLimit((n) => n + PAGE)
            }}
          />
        </View>
      )}
    </>
  )
}

function Statement({ card }: { card: CardAccount }) {
  const sheet = useSheet()
  const { result, reload } = useCardEntries([card])
  const [asked, setAsked] = useState<YearMonth | null>(null)
  const today = toLocalDate(new Date())
  if (result === null) return <Loading />
  if (!result.ok) return <Failure error={result.error} onRetry={reload} />

  const input = statementInput(card, result.value, today)
  const month = asked ?? currentStatement(input).month
  const statement = statementFor(month, input)
  const items = newestFirst(
    result.value.filter((t) => statementOf(t.occurredOn, card.card).month === month),
  )
  const limit =
    card.card.limitCents === null
      ? null
      : cardLimit(card.card.limitCents, cardBalance(card, result.value))
  const late = statement.status === 'overdue'
  return (
    <>
      <View style={styles.months}>
        <Press
          style={styles.arrow}
          accessibilityLabel="Fatura anterior"
          onPress={() => {
            setAsked(shiftMonth(month, -1))
          }}
        >
          <ChevronLeft size={22} color={color.ink} />
        </Press>
        <Txt as="headline" align="center" style={styles.flex} accessibilityLiveRegion="polite">
          {statementTitle(month)}
        </Txt>
        <Press
          style={styles.arrow}
          accessibilityLabel="Próxima fatura"
          onPress={() => {
            setAsked(shiftMonth(month, 1))
          }}
        >
          <ChevronRight size={22} color={color.ink} />
        </Press>
      </View>
      <View style={[styles.top, styles.after]}>
        <Txt as="subheadMedium" tone={late ? 'expenseText' : 'sub'}>
          {STATUS_LABELS[statement.status]}
          {statement.paidCents > 0 && statement.remainingCents > 0
            ? ` · já pago ${formatBRL(statement.paidCents)}`
            : ''}
        </Txt>
        <BigMoney
          cents={
            statement.remainingCents > 0
              ? statement.remainingCents
              : Math.max(0, statement.totalCents)
          }
          as="heroSmall"
        />
        <Txt tone="sub">{statementLine(statement, today)}</Txt>
        {statement.totalCents < 0 && (
          <Txt as="footnote" tone="sub">
            Os estornos passaram das compras: {formatBRL(-statement.totalCents)} abatem a próxima
            fatura.
          </Txt>
        )}
      </View>
      <View style={[styles.gutter, styles.after, styles.buttons]}>
        {statement.remainingCents > 0 && (
          <Button
            title="Registrar pagamento"
            // Aberta, ainda recebe compra: pagar antes é possível, não o esperado.
            kind={statement.status === 'open' ? 'quiet' : 'primary'}
            onPress={() => {
              sheet.open({
                title: 'Pagar fatura',
                bare: true,
                body: <PayForm card={card} suggestedCents={statement.remainingCents} />,
              })
            }}
          />
        )}
        <EditButton account={card} />
      </View>
      {limit !== null && card.card.limitCents !== null && (
        <Section title="Limite">
          <Card style={styles.limit}>
            <CompareBar
              label={`Usado ${String(Math.round((limit.usedCents / card.card.limitCents) * 100))}%`}
              value={`Livre ${formatBRL(Math.max(0, limit.availableCents))} de ${formatBRL(card.card.limitCents)}`}
              share={limit.usedCents / card.card.limitCents}
              track
              tint={limit.usedCents > card.card.limitCents * 0.8 ? color.warning : chart[0]}
            />
          </Card>
        </Section>
      )}
      {items.length === 0 ? (
        <View style={[styles.gutter, styles.after]}>
          <Txt tone="sub" align="center">
            Nenhum lançamento nesta fatura.
          </Txt>
        </View>
      ) : (
        <DayList rows={items} today={today} />
      )}
    </>
  )
}

function newestFirst(rows: readonly Transaction[]): Transaction[] {
  return [...rows].sort((a, b) =>
    a.occurredOn === b.occurredOn
      ? b.createdAt.localeCompare(a.createdAt)
      : b.occurredOn.localeCompare(a.occurredOn),
  )
}

function Loading() {
  return (
    <View style={[styles.gutter, styles.loading]}>
      <Skeleton width={120} height={18} />
      <Skeleton width={220} height={52} />
      <Skeleton height={192} round={26} />
    </View>
  )
}

const styles = StyleSheet.create({
  limit: { paddingTop: 8 },
  gutter: { paddingHorizontal: space.gutter },
  loading: { gap: 14 },
  top: { paddingHorizontal: space.gutter, gap: 4 },
  after: { marginTop: 18 },
  buttons: { gap: 8 },
  flex: { flex: 1 },
  months: {
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: space.gutter,
    borderRadius: 24,
    backgroundColor: color.card,
  },
  arrow: { width: 52, height: space.touch, alignItems: 'center', justifyContent: 'center' },
})
