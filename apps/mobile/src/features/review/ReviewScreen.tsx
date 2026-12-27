/** Conferir o que veio do extrato: um cartão por vez, com a categoria já sugerida. */
import { plural } from '@financas/app-data/import/domain/importText.ts'
import { categoryLabel } from '@financas/app-data/ledger/domain/categoryTree.ts'
import {
  LEDGER_ERROR_MESSAGES,
  ok,
  type LedgerResult,
} from '@financas/app-data/ledger/domain/errors.ts'
import type { Transaction } from '@financas/app-data/ledger/domain/types.ts'
import { useLedgerData, useLedgerGateway } from '@financas/app-data/ledger/session/useLedger.ts'
import { formatSignedBRL } from '@financas/app-data/lib/format.ts'
import { useLoad } from '@financas/app-data/lib/useLoad.ts'
import {
  duplicateSearchWindow,
  findLikelyManualDuplicates,
  guessCategory,
  kindOfAmount,
  ruleKeyOf,
  toLocalDate,
} from '@financas/core'
import { useRouter } from 'expo-router'
import { useCallback, useRef, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import Animated, { FadeOutLeft, LinearTransition } from 'react-native-reanimated'

import { motion, space } from '../../theme/tokens.ts'
import { Button, Card, Empty, LinkButton, Tile } from '../../ui/blocks.tsx'
import { Chip } from '../../ui/Chip.tsx'
import { haptic } from '../../ui/haptics.ts'
import { CircleCheck } from '../../ui/icons.ts'
import { RowMoney } from '../../ui/Money.tsx'
import { PushScreen } from '../../ui/PushScreen.tsx'
import { useSheet } from '../../ui/Sheet.tsx'
import { Skeleton } from '../../ui/Skeleton.tsx'
import { useToast } from '../../ui/Toast.tsx'
import { Txt } from '../../ui/Txt.tsx'
import { AccountPicker, CategoryPicker } from '../entry/pickers.tsx'
import { useEntryHistory } from '../entry/useEntryHistory.ts'
import { lookOf } from '../ledger/categoryLook.ts'
import { relativeDay } from '../ledger/days.ts'
import { PairForm } from '../ledger/PairForm.tsx'
import { NoticeQueue, useWaitingNotices } from '../notices/NoticesScreen.tsx'
import { Failure } from '../session/Failure.tsx'
import { InvoiceLeftovers, useInvoiceLeftovers } from './InvoiceLeftovers.tsx'

const PAGE = 20

export function ReviewScreen() {
  return (
    <PushScreen title="Conferir">
      <Content />
    </PushScreen>
  )
}

function Content() {
  const left = useInvoiceLeftovers()
  const notices = useWaitingNotices().length
  const invoice = left === null ? 0 : left.lines.length + left.unread.length
  return (
    <>
      {notices > 0 && (
        <View style={styles.part}>
          <Txt as="subhead" tone="sub" style={styles.origin}>
            Avisados pelo banco no celular
          </Txt>
          <NoticeQueue />
        </View>
      )}
      {left !== null && invoice > 0 && (
        <View style={styles.part}>
          {notices > 0 && (
            <Txt as="subhead" tone="sub" style={styles.origin}>
              Da fatura automática
            </Txt>
          )}
          <InvoiceLeftovers left={left} />
        </View>
      )}
      <Body alone={notices + invoice === 0} />
    </>
  )
}

interface Queue {
  pending: Transaction[]
  /** Importado → o lançado à mão que parece ser o mesmo. */
  duplicates: Map<string, Transaction>
}

/** `alone`: não há nada da fatura acima, então a fila vazia merece o recado. */
function Body({ alone }: { alone: boolean }) {
  const gateway = useLedgerGateway()
  const router = useRouter()
  const toast = useToast()
  const { categories, status } = useLedgerData()
  const history = useEntryHistory()
  const load = useCallback(async (): Promise<LedgerResult<Queue>> => {
    const pending = await gateway.listPendingReview()
    if (!pending.ok) return pending
    const window = duplicateSearchWindow(pending.value)
    if (window === null) return ok({ pending: [], duplicates: new Map<string, Transaction>() })
    const manual = await gateway.listManualTransactions(window.accountIds, window.from, window.to)
    if (!manual.ok) return manual
    const byId = new Map(manual.value.map((t) => [t.id, t]))
    const duplicates = new Map<string, Transaction>()
    for (const [importedId, manualId] of findLikelyManualDuplicates(pending.value, manual.value)) {
      const found = byId.get(manualId)
      if (found !== undefined) duplicates.set(importedId, found)
    }
    return ok({ pending: pending.value, duplicates })
  }, [gateway])
  const { result, reload } = useLoad('conferir', load)

  const [chosen, setChosen] = useState<ReadonlyMap<string, string | null>>(new Map())
  const [done, setDone] = useState<ReadonlySet<string>>(new Set())
  const [notSame, setNotSame] = useState<ReadonlySet<string>>(new Set())
  const [limit, setLimit] = useState(PAGE)
  const [busy, setBusy] = useState(false)
  const lock = useRef(false)

  if (result === null || status === 'loading') {
    return (
      <View style={styles.list}>
        <Skeleton height={180} round={26} />
        <Skeleton height={180} round={26} />
      </View>
    )
  }
  if (!result.ok) return <Failure error={result.error} onRetry={reload} />

  const pending = result.value.pending.filter((t) => !done.has(t.id))
  const categoryOf = (t: Transaction): string | null => {
    const picked = chosen.get(t.id)
    if (picked !== undefined) return picked
    return (
      t.categoryId ??
      guessCategory(t.description, kindOfAmount(t.amountCents), { ...history, categories })
    )
  }

  const run = async <T,>(
    action: () => Promise<LedgerResult<T>>,
    after: (value: T) => { ids: string[]; text: string },
  ) => {
    if (lock.current) return
    lock.current = true
    setBusy(true)
    const outcome = await action()
    lock.current = false
    setBusy(false)
    if (!outcome.ok) {
      haptic.reject()
      toast({ tone: 'problem', text: LEDGER_ERROR_MESSAGES[outcome.error] })
      return
    }
    haptic.done()
    const { ids, text } = after(outcome.value)
    setDone((old) => new Set([...old, ...ids]))
    toast({ text })
  }

  const confirm = (items: readonly Transaction[]) =>
    run(
      () =>
        gateway.confirmReview(
          items.map((t) => {
            const categoryId = categoryOf(t)
            return {
              id: t.id,
              categoryId,
              pattern: categoryId === null ? null : ruleKeyOf(t.description),
            }
          }),
        ),
      () => ({
        ids: items.map((t) => t.id),
        text:
          items.length === 1 ? 'Conferido.' : `${plural(items.length, 'conferido', 'conferidos')}.`,
      }),
    )

  if (pending.length === 0 && !alone) return null
  if (pending.length === 0) {
    return (
      <View style={styles.list}>
        <Empty
          icon={CircleCheck}
          title="Tudo conferido"
          text="Quando você importar um extrato, os lançamentos novos aparecem aqui."
        />
        <Button
          title="Importar extrato"
          kind="quiet"
          onPress={() => {
            router.replace('/importar')
          }}
        />
      </View>
    )
  }

  const ready = pending.filter((t) => categoryOf(t) !== null && !result.value.duplicates.has(t.id))
  return (
    <View style={styles.list}>
      <Txt tone="sub">
        {plural(pending.length, 'lançamento veio', 'lançamentos vieram')} do extrato. O app aprende
        com cada categoria que você escolhe.
      </Txt>
      {ready.length > 1 && (
        <Button
          title={`Confirmar ${plural(ready.length, 'com categoria', 'com categoria')}`}
          disabled={busy}
          onPress={() => void confirm(ready)}
        />
      )}
      {pending.slice(0, limit).map((t) => (
        <Animated.View
          key={t.id}
          layout={LinearTransition.springify().damping(28).stiffness(260)}
          exiting={FadeOutLeft.duration(motion.quick)}
        >
          <Item
            transaction={t}
            categoryId={categoryOf(t)}
            duplicate={notSame.has(t.id) ? undefined : result.value.duplicates.get(t.id)}
            busy={busy}
            onCategory={(id) => {
              setChosen((old) => new Map(old).set(t.id, id))
            }}
            onConfirm={() => void confirm([t])}
            onNotSame={() => {
              setNotSame((old) => new Set([...old, t.id]))
            }}
            onSame={(manual) =>
              void run(
                () => gateway.mergeDuplicate(t.id, manual.id, chosen.get(t.id) ?? null),
                (confirmed) => ({
                  ids: confirmed ? [t.id] : [],
                  text: confirmed
                    ? 'Ficou um lançamento só.'
                    : 'Ficou um lançamento só. Falta a categoria dele.',
                }),
              )
            }
            onCardPayment={(from) =>
              void run(
                () => gateway.markCardPayment(t.id, from),
                () => ({ ids: [t.id], text: 'Virou pagamento da fatura.' }),
              )
            }
          />
        </Animated.View>
      ))}
      {pending.length > limit && (
        <Button
          title={`Mostrar mais ${String(Math.min(PAGE, pending.length - limit))}`}
          kind="quiet"
          onPress={() => {
            setLimit((n) => n + PAGE)
          }}
        />
      )}
    </View>
  )
}

function Item({
  transaction: t,
  categoryId,
  duplicate,
  busy,
  onCategory,
  onConfirm,
  onSame,
  onNotSame,
  onCardPayment,
}: {
  transaction: Transaction
  categoryId: string | null
  duplicate: Transaction | undefined
  busy: boolean
  onCategory: (id: string | null) => void
  onConfirm: () => void
  onSame: (manual: Transaction) => void
  onNotSame: () => void
  onCardPayment: (fromAccountId: string) => void
}) {
  const { accounts, categories } = useLedgerData()
  const sheet = useSheet()
  const today = toLocalDate(new Date())
  const category = categories.find((c) => c.id === categoryId) ?? null
  const look = lookOf(category)
  const account = accounts.find((a) => a.id === t.accountId)
  // Entrada no cartão pode ser o pagamento da fatura que veio no extrato (ADR 0015).
  const payFrom =
    account?.kind === 'credit_card' && t.amountCents > 0 && duplicate === undefined
      ? accounts.filter((a) => a.archivedAt === null && a.kind !== 'credit_card')
      : []
  return (
    <Card style={styles.card}>
      <View style={styles.head}>
        <Tile icon={look.icon} tint={look.tint} />
        <View style={styles.flex}>
          <Txt as="bodyMedium">{t.description}</Txt>
          <Txt as="footnote" tone="sub">
            {relativeDay(t.occurredOn, today)}
            {account === undefined ? '' : ` · ${account.name}`}
          </Txt>
        </View>
        <RowMoney cents={t.amountCents} />
      </View>

      {duplicate !== undefined ? (
        <>
          <Txt as="subhead">
            Parece “{duplicate.description}” ({relativeDay(duplicate.occurredOn, today)}), que você
            já tinha lançado. É o mesmo?
          </Txt>
          <View style={styles.pair}>
            <View style={styles.flex}>
              <Button
                title="É o mesmo"
                disabled={busy}
                onPress={() => {
                  onSame(duplicate)
                }}
              />
            </View>
            <View style={styles.flex}>
              <Button title="Não é" kind="quiet" disabled={busy} onPress={onNotSame} />
            </View>
          </View>
        </>
      ) : (
        <>
          <View style={styles.pair}>
            <Chip
              title={category === null ? 'Escolher categoria' : categoryLabel(category, categories)}
              icon={look.icon}
              tint={look.tint}
              label={`Categoria de ${t.description}: ${category?.name ?? 'nenhuma'}`}
              onPress={() => {
                sheet.open({
                  title: 'Categoria',
                  body: (
                    <CategoryPicker
                      kind={kindOfAmount(t.amountCents)}
                      value={categoryId}
                      onChange={(next) => {
                        onCategory(next?.id ?? null)
                        sheet.close()
                      }}
                    />
                  ),
                })
              }}
            />
          </View>
          <Button
            title="Confirmar"
            kind="quiet"
            disabled={busy}
            onPress={onConfirm}
            label={`Confirmar ${t.description}, ${formatSignedBRL(t.amountCents)}`}
          />
          {t.installment === null && payFrom.length === 0 && (
            <LinkButton
              title="Foi transferência entre contas"
              onPress={() => {
                sheet.open({ title: 'Entre contas', body: <PairForm transaction={t} /> })
              }}
            />
          )}
          {payFrom.length > 0 && (
            <LinkButton
              title="É pagamento da fatura"
              onPress={() => {
                sheet.open({
                  title: 'De que conta saiu?',
                  body: (
                    <AccountPicker
                      accounts={payFrom}
                      value={null}
                      onChange={(id) => {
                        sheet.close()
                        onCardPayment(id)
                      }}
                    />
                  ),
                })
              }}
            />
          )}
        </>
      )}
    </Card>
  )
}

const styles = StyleSheet.create({
  part: { marginBottom: 24 },
  origin: { paddingHorizontal: space.gutter, marginBottom: 8 },
  list: { paddingHorizontal: space.gutter, gap: space.gap },
  card: { gap: 14 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  flex: { flex: 1 },
  pair: { flexDirection: 'row', gap: 8 },
})
