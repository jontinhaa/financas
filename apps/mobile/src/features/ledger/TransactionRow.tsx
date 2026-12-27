import { formatSignedBRL } from '@financas/app-data/lib/format.ts'
import type { Transaction } from '@financas/app-data/ledger/domain/types.ts'
import { useLedgerData } from '@financas/app-data/ledger/session/useLedger.ts'
import { isPendingId } from '@financas/app-data/offline/queue.ts'
import { toLocalDate } from '@financas/core'

import { color } from '../../theme/tokens.ts'
import { Row, Tile } from '../../ui/blocks.tsx'
import { CreditCard } from '../../ui/icons.ts'
import { RowMoney } from '../../ui/Money.tsx'
import { useSheet } from '../../ui/Sheet.tsx'
import { lookOf } from './categoryLook.ts'
import { relativeDay } from './days.ts'
import { TransactionDetail } from './TransactionDetail.tsx'

export function TransactionRow({
  transaction: t,
  showDay = false,
}: {
  transaction: Transaction
  showDay?: boolean
}) {
  const { accounts, categories } = useLedgerData()
  const sheet = useSheet()
  const category = categories.find((c) => c.id === t.categoryId) ?? null
  const account = accounts.find((a) => a.id === t.accountId)?.name ?? ''
  const look = t.transferId === null ? lookOf(category) : { icon: CreditCard, tint: color.sub }
  const subject = t.transferId === null ? (category?.name ?? 'Sem categoria') : 'Entre contas'
  const place = showDay ? relativeDay(t.occurredOn, toLocalDate(new Date())) : account
  const parcel =
    t.installment === null
      ? ''
      : ` · ${String(t.installment.number)}/${String(t.installment.count)}`
  const waiting = isPendingId(t.id) ? ' · aguardando envio' : ''
  return (
    <Row
      leading={<Tile icon={look.icon} tint={look.tint} />}
      title={t.description}
      detail={`${subject} · ${place}${parcel}${waiting}`}
      trailing={<RowMoney cents={t.amountCents} />}
      label={`${t.description}, ${formatSignedBRL(t.amountCents)}, ${subject}, ${place}${parcel === '' ? '' : `, parcela ${parcel.slice(3).replace('/', ' de ')}`}${waiting === '' ? '' : ', aguardando envio'}`}
      onPress={() => {
        sheet.open({
          title: t.transferId !== null ? 'Transferência' : t.amountCents > 0 ? 'Receita' : 'Gasto',
          body: <TransactionDetail transaction={t} />,
        })
      }}
    />
  )
}
