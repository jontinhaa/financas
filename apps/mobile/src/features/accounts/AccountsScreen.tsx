import { STATUS_LABELS } from '@financas/app-data/card/domain/cardText.ts'
import {
  isCardAccount,
  statementInput,
  useCardEntries,
  type CardAccount,
} from '@financas/app-data/card/session/useCardEntries.ts'
import type { Account, Transaction } from '@financas/app-data/ledger/domain/types.ts'
import { useBalances, useLedgerData } from '@financas/app-data/ledger/session/useLedger.ts'
import { formatBRL } from '@financas/app-data/lib/format.ts'
import { cardStatements, sumCents, toLocalDate, type Cents } from '@financas/core'
import { useRouter } from 'expo-router'
import { StyleSheet, View } from 'react-native'

import { chart, color, space } from '../../theme/tokens.ts'
import { Card, CompareBar, Group, Row, Section, Tile } from '../../ui/blocks.tsx'
import { ArrowLeftRight, CreditCard, FileUp, Plus } from '../../ui/icons.ts'
import { BigMoney } from '../../ui/Money.tsx'
import { PushScreen } from '../../ui/PushScreen.tsx'
import { useSheet } from '../../ui/Sheet.tsx'
import { Skeleton } from '../../ui/Skeleton.tsx'
import { Txt } from '../../ui/Txt.tsx'
import { useOpenEntry } from '../entry/useOpenEntry.tsx'
import { Failure } from '../session/Failure.tsx'
import { BalanceCheckRow } from './BalanceCheck.tsx'
import { AccountForm } from './AccountForm.tsx'
import { splitSavings } from './splitSavings.ts'
import { ACCOUNT_LOOKS } from './looks.ts'
import { statementLine } from './statementLine.ts'

export function AccountsScreen() {
  return (
    <PushScreen title="Contas">
      <Body />
    </PushScreen>
  )
}

function Body() {
  const router = useRouter()
  const { accounts, status, error, reload } = useLedgerData()
  const balances = useBalances()
  const active = accounts.filter((a) => a.archivedAt === null)
  const cards = active.filter(isCardAccount)
  const cash = active.filter((a) => a.kind !== 'credit_card')

  return (
    <>
      {status === 'error' && <Failure error={error ?? 'unknown'} onRetry={reload} />}
      {status !== 'error' && balances.status === 'error' && <Failure error={balances.error} />}
      {status !== 'error' && balances.status === 'loading' && (
        <View style={styles.loading}>
          <Skeleton width={120} height={18} />
          <Skeleton width={220} height={52} />
          <Skeleton height={192} round={26} />
        </View>
      )}
      {status === 'ready' && balances.status === 'ready' && (
        <>
          <Total {...splitSavings(cash, balances.byAccount)} hasCards={cards.length > 0} />
          <Section>
            <Group>
              {cash.map((a) => {
                const look = ACCOUNT_LOOKS[a.kind]
                return (
                  <Row
                    key={a.id}
                    leading={<Tile icon={look.icon} tint={look.tint} />}
                    title={a.name}
                    detail={look.name}
                    trailing={
                      <Txt as="bodyMedium" tabular>
                        {formatBRL(balances.byAccount.get(a.id) ?? 0)}
                      </Txt>
                    }
                    label={`${a.name}, ${look.name}, ${formatBRL(balances.byAccount.get(a.id) ?? 0)}`}
                    onPress={() => {
                      router.push(`/conta/${a.id}`)
                    }}
                  />
                )
              })}
            </Group>
          </Section>
          {cards.length > 0 && <Cards cards={cards} />}
          <Tools
            archived={accounts.filter((a) => a.archivedAt !== null)}
            cash={cash}
            balances={balances.byAccount}
          />
        </>
      )}
    </>
  )
}

/** O que se faz com as contas, no fim da lista. */
function Tools({
  archived,
  cash,
  balances,
}: {
  archived: readonly Account[]
  cash: readonly Account[]
  balances: ReadonlyMap<string, Cents>
}) {
  const router = useRouter()
  const sheet = useSheet()
  const openEntry = useOpenEntry()
  return (
    <Section>
      <Group>
        <BalanceCheckRow accounts={cash} balances={balances} />
        <Row
          leading={<Tile icon={ArrowLeftRight} tint={chart[0]} />}
          title="Transferir entre contas"
          chevron
          onPress={() => {
            openEntry({ start: { kind: 'transfer' } })
          }}
        />
        <Row
          leading={<Tile icon={FileUp} tint={chart[2]} />}
          title="Importar extrato"
          chevron
          onPress={() => {
            router.push('/importar')
          }}
        />
        <Row
          leading={<Tile icon={Plus} tint={chart[5]} />}
          title="Nova conta ou cartão"
          chevron
          onPress={() => {
            sheet.open({ title: 'Nova conta', body: <AccountForm /> })
          }}
        />
      </Group>
      {archived.length > 0 && (
        <View style={styles.archived}>
          <Txt as="subheadMedium" tone="sub">
            Arquivadas
          </Txt>
          <Group>
            {archived.map((a) => (
              <Row
                key={a.id}
                leading={<Tile icon={ACCOUNT_LOOKS[a.kind].icon} tint={color.sub} />}
                title={a.name}
                detail={ACCOUNT_LOOKS[a.kind].name}
                chevron
                onPress={() => {
                  router.push(`/conta/${a.id}`)
                }}
              />
            ))}
          </Group>
        </View>
      )}
    </Section>
  )
}

/** O dinheiro do dia em destaque; o guardado, dito à parte, para não parecer que dá para gastar. */
function Total({
  spendCents,
  savedCents,
  hasCards,
}: {
  spendCents: Cents
  savedCents: Cents
  hasCards: boolean
}) {
  return (
    <View style={styles.total}>
      <Txt as="subhead" tone="sub">
        {savedCents === 0 ? 'Saldo de hoje' : 'Para usar'}
      </Txt>
      <BigMoney cents={spendCents} as="heroSmall" />
      {savedCents !== 0 && <Txt tone="sub">E {formatBRL(savedCents)} guardados.</Txt>}
      {hasCards && (
        <Txt as="footnote" tone="sub">
          O cartão fica fora desta soma.
        </Txt>
      )}
    </View>
  )
}

function Cards({ cards }: { cards: readonly CardAccount[] }) {
  const { result, reload } = useCardEntries(cards)
  if (result === null) {
    return (
      <Section title="Cartões">
        <Skeleton height={150} round={26} />
      </Section>
    )
  }
  if (!result.ok) return <Failure error={result.error} onRetry={reload} />
  return (
    <Section title="Cartões">
      <View style={styles.stack}>
        {cards.map((card) => (
          <CardBlock key={card.id} card={card} rows={result.value} />
        ))}
      </View>
    </Section>
  )
}

function CardBlock({ card, rows }: { card: CardAccount; rows: readonly Transaction[] }) {
  const router = useRouter()
  const today = toLocalDate(new Date())
  const all = cardStatements(statementInput(card, rows, today))
  // A que pede atenção primeiro: vencida, depois fechada, depois a aberta.
  const statement =
    all.find((s) => s.status === 'overdue') ??
    all.find((s) => s.status === 'closed') ??
    all.find((s) => s.status === 'open')
  const owed = sumCents(all.map((s) => s.remainingCents))
  const limit = card.card.limitCents
  return (
    <Card
      label={`${card.name}, ${statement === undefined ? 'sem fatura em aberto' : `${formatBRL(statement.remainingCents)}. ${statementLine(statement, today)}`}`}
      onPress={() => {
        router.push(`/conta/${card.id}`)
      }}
    >
      <View style={styles.cardHead}>
        <Tile icon={CreditCard} tint={color.sub} />
        <Txt as="headline" style={styles.name}>
          {card.name}
        </Txt>
        {statement !== undefined && (
          <Txt as="footnote" tone={statement.status === 'overdue' ? 'expense' : 'sub'}>
            {STATUS_LABELS[statement.status]}
          </Txt>
        )}
      </View>
      <View style={styles.amount}>
        <BigMoney cents={statement?.remainingCents ?? 0} />
        <Txt as="footnote" tone="sub">
          {statement === undefined ? 'Sem fatura em aberto.' : statementLine(statement, today)}
        </Txt>
      </View>
      {limit !== null && limit > 0 && (
        <CompareBar
          label={`Usado ${String(Math.round((owed / limit) * 100))}%`}
          value={
            owed > limit
              ? `Passou ${formatBRL(owed - limit)} de ${formatBRL(limit)}`
              : `Livre ${formatBRL(limit - owed)} de ${formatBRL(limit)}`
          }
          share={owed / limit}
          track
          tint={owed / limit > 0.8 ? color.warning : chart[0]}
        />
      )}
    </Card>
  )
}

const styles = StyleSheet.create({
  archived: { gap: 10, marginTop: 24 },
  loading: { paddingHorizontal: space.gutter, gap: 14 },
  total: { paddingHorizontal: space.gutter, gap: 2 },
  stack: { gap: space.gap },
  cardHead: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  name: { flex: 1 },
  amount: { marginTop: 12, gap: 2 },
})
