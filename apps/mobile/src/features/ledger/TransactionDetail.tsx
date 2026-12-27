/** O lançamento inteiro: o que é, como se compara e o que dá para fazer com ele. */
import type { Transaction } from '@financas/app-data/ledger/domain/types.ts'
import { categoryLabel } from '@financas/app-data/ledger/domain/categoryTree.ts'
import { useLedgerData, useLedgerGateway } from '@financas/app-data/ledger/session/useLedger.ts'
import { formatBRL } from '@financas/app-data/lib/format.ts'
import { useLoad } from '@financas/app-data/lib/useLoad.ts'
import { isPendingId } from '@financas/app-data/offline/queue.ts'
import { addDays, merchantStats, toLocalDate, type MerchantStats } from '@financas/core'
import type { LucideIcon } from 'lucide-react-native'
import { useCallback, useState } from 'react'
import { StyleSheet, View } from 'react-native'

import { color, radius, space } from '../../theme/tokens.ts'
import { Button, Group, LinkButton, Tile } from '../../ui/blocks.tsx'
import { Copy, CreditCard, Pencil, Store, Trash } from '../../ui/icons.ts'
import { BigMoney } from '../../ui/Money.tsx'
import { Press } from '../../ui/Press.tsx'
import { useSheet } from '../../ui/Sheet.tsx'
import { Txt } from '../../ui/Txt.tsx'
import { useOpenEntry } from '../entry/useOpenEntry.tsx'
import { lookOf } from './categoryLook.ts'
import { OwedForm } from '../owed/OwedForm.tsx'
import { onDay, dayLabel } from './days.ts'
import { PairForm } from './PairForm.tsx'
import { useDeleteEntry } from './useDeleteEntry.ts'

export function TransactionDetail({ transaction: t }: { transaction: Transaction }) {
  const { accounts, categories, tags } = useLedgerData()
  const { open, close } = useSheet()
  const openEntry = useOpenEntry()
  const remove = useDeleteEntry()
  const [asking, setAsking] = useState(false)
  const today = toLocalDate(new Date())
  const category = categories.find((c) => c.id === t.categoryId) ?? null
  const isTransfer = t.transferId !== null
  const look = isTransfer ? { icon: CreditCard, tint: color.sub } : lookOf(category)
  const account = accounts.find((a) => a.id === t.accountId)?.name ?? 'Conta'
  const names = t.tagIds.flatMap((id) => tags.find((tag) => tag.id === id)?.name ?? [])

  const lines: (readonly [string, string])[] = [
    [
      'Categoria',
      isTransfer
        ? 'Entre contas, não conta como gasto'
        : category === null
          ? 'Sem categoria'
          : categoryLabel(category, categories),
    ],
    [t.amountCents > 0 ? 'Entrou em' : 'Saiu de', account],
    ['Data', dayLabel(t.occurredOn, today)],
  ]
  if (t.installment !== null) {
    lines.push(['Parcela', `${String(t.installment.number)} de ${String(t.installment.count)}`])
  }
  if (names.length > 0) lines.push(['Tags', names.join(', ')])
  if (t.bankDescription !== null && t.bankDescription !== t.description) {
    lines.push(['No extrato', t.bankDescription])
  }
  if (isPendingId(t.id)) lines.push(['Envio', 'Guardado no celular, esperando a internet'])

  const erase = (whole: boolean) => {
    close()
    void remove(t, whole)
  }

  return (
    <View style={styles.detail}>
      <View style={styles.top}>
        <Tile icon={look.icon} tint={look.tint} size={60} />
        <Txt as="title" align="center">
          {t.description}
        </Txt>
        <BigMoney cents={Math.abs(t.amountCents)} as="heroSmall" />
      </View>

      {asking && t.installment !== null ? (
        <View style={styles.ask}>
          <Txt align="center">
            Excluir só a parcela {String(t.installment.number)} ou a compra inteira, com as{' '}
            {String(t.installment.count)}?
          </Txt>
          <Button
            title={`As ${String(t.installment.count)} parcelas`}
            onPress={() => {
              erase(true)
            }}
          />
          <Button
            title="Só esta parcela"
            kind="quiet"
            onPress={() => {
              erase(false)
            }}
          />
          <LinkButton
            title="Cancelar"
            onPress={() => {
              setAsking(false)
            }}
          />
        </View>
      ) : (
        <View style={styles.actions}>
          {!isTransfer && (
            <>
              <Action
                icon={Pencil}
                title="Editar"
                onPress={() => {
                  openEntry({ editing: t })
                }}
              />
              <Action
                icon={Copy}
                title="Repetir"
                onPress={() => {
                  openEntry({
                    start: {
                      kind: t.amountCents < 0 ? 'expense' : 'income',
                      cents: Math.abs(t.amountCents),
                      description: t.description,
                      accountId: t.accountId,
                      categoryId: t.categoryId,
                      tagIds: t.tagIds,
                    },
                  })
                }}
              />
            </>
          )}
          <Action
            icon={Trash}
            title="Excluir"
            danger
            onPress={() => {
              if (t.installment === null) erase(false)
              else setAsking(true)
            }}
          />
        </View>
      )}

      <Merchant transaction={t} today={today} />

      <Group inset={16} onGlass>
        {lines.map(([name, value]) => (
          <View key={name} style={styles.line} accessible>
            <Txt tone="sub">{name}</Txt>
            <Txt style={styles.value} align="right">
              {value}
            </Txt>
          </View>
        ))}
      </Group>
      {!isTransfer && t.amountCents < 0 && !isPendingId(t.id) && (
        <LinkButton
          title="Alguém vai te devolver"
          onPress={() => {
            open({ title: 'Quem vai devolver', body: <OwedForm expense={t} /> })
          }}
        />
      )}
      {!isTransfer && t.installment === null && !isPendingId(t.id) && (
        <LinkButton
          title="Foi transferência entre contas"
          onPress={() => {
            open({ title: 'Entre contas', body: <PairForm transaction={t} /> })
          }}
        />
      )}
      {isTransfer && (
        <Txt as="footnote" tone="sub" align="center">
          Para corrigir o valor ou a data, exclua e faça de novo: as duas pontas saem juntas.
        </Txt>
      )}
    </View>
  )
}

function Action({
  icon: Icon,
  title,
  danger = false,
  onPress,
}: {
  icon: LucideIcon
  title: string
  danger?: boolean
  onPress: () => void
}) {
  return (
    <Press style={styles.action} onPress={onPress}>
      <Icon size={20} color={danger ? color.expenseText : color.ink} />
      <Txt as="subheadMedium" tone={danger ? 'expenseText' : 'ink'}>
        {title}
      </Txt>
    </Press>
  )
}

/** Seis janelas de 30 dias, mais a folga. */
const MERCHANT_LOOKBACK_DAYS = 185

/** "Nesta loja": quanto já foi ali no mês e se é mais que o costume. */
function Merchant({ transaction: t, today }: { transaction: Transaction; today: string }) {
  const gateway = useLedgerGateway()
  const load = useCallback(
    () =>
      gateway.listTransactionsBetween(
        addDays(t.occurredOn, -MERCHANT_LOOKBACK_DAYS),
        addDays(t.occurredOn, 1),
      ),
    [gateway, t.occurredOn],
  )
  const { result } = useLoad(`loja:${t.id}`, load)
  const stats = result?.ok === true ? merchantStats(result.value, t) : null
  if (stats === null) return null
  return (
    <View style={styles.merchant} accessible>
      <Store size={20} color={color.sub} />
      <View style={styles.value}>
        <Txt as="subheadMedium">{merchantTitle(stats)}</Txt>
        <Txt as="footnote" tone="sub">
          {merchantDetail(stats, today)}
        </Txt>
      </View>
    </View>
  )
}

export function merchantTitle(stats: MerchantStats): string {
  return stats.times === 1
    ? `${formatBRL(stats.cents)} neste lugar em 30 dias`
    : `${String(stats.times)} vezes neste lugar em 30 dias: ${formatBRL(stats.cents)}`
}

/** Diferença abaixo disto é o normal da pessoa. */
const SAME_PERCENT = 15

export function merchantDetail(stats: MerchantStats, today: string): string {
  const before =
    stats.previousOn === null ? '' : `Antes desta, foi ${onDay(stats.previousOn, today)}. `
  if (stats.usualCents === null || stats.usualCents === 0) return before.trim()
  const diff = stats.cents - stats.usualCents
  if (Math.abs(diff) * 100 <= stats.usualCents * SAME_PERCENT) return `${before}É o seu normal.`
  return `${before}São ${formatBRL(Math.abs(diff))} a ${diff > 0 ? 'mais' : 'menos'} que o seu normal.`
}

const styles = StyleSheet.create({
  detail: { gap: 18 },
  top: { alignItems: 'center', gap: 6 },
  ask: { gap: 10 },
  actions: { flexDirection: 'row', gap: 8 },
  action: {
    flex: 1,
    minHeight: 60,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    borderRadius: 20,
    backgroundColor: color.onGlass,
  },
  merchant: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 16,
    borderRadius: radius.card,
    backgroundColor: color.onGlass,
  },
  line: {
    minHeight: space.touch,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  value: { flex: 1 },
})
