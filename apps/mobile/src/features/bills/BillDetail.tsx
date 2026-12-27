/** Um vencimento aberto: pagar, dizer que já pagou, pular ou mudar a conta. */
import type { Transaction } from '@financas/app-data/ledger/domain/types.ts'
import { useLedgerGateway } from '@financas/app-data/ledger/session/useLedger.ts'
import { formatBRL } from '@financas/app-data/lib/format.ts'
import { useLoad } from '@financas/app-data/lib/useLoad.ts'
import { addDays, type BillDue, type LocalDate } from '@financas/core'
import { useCallback, useState } from 'react'
import { StyleSheet, View } from 'react-native'

import { Button, Group, LinkButton, Row } from '../../ui/blocks.tsx'
import { BigMoney } from '../../ui/Money.tsx'
import { useSheet } from '../../ui/Sheet.tsx'
import { Txt } from '../../ui/Txt.tsx'
import { useOpenEntry } from '../entry/useOpenEntry.tsx'
import { relativeDay } from '../ledger/days.ts'
import { BillForm } from './BillForm.tsx'
import { dueDetail, repeatText } from './billText.ts'
import { useBillActions } from './useBillActions.ts'

export function BillDetail({ due, today }: { due: BillDue; today: LocalDate }) {
  const { open, close } = useSheet()
  const openEntry = useOpenEntry()
  const { saving, answer, remove, run } = useBillActions()
  const gateway = useLedgerGateway()
  const [asking, setAsking] = useState(false)
  const [choosing, setChoosing] = useState(false)
  const { bill } = due
  const isOpen = due.state === 'due' || due.state === 'late'

  const pay = () => {
    openEntry({
      start: {
        kind: 'expense',
        cents: due.amountCents,
        description: bill.name,
        categoryId: bill.categoryId,
        ...(bill.accountId !== null && { accountId: bill.accountId }),
      },
      onSaved: (id) => {
        void answer(due, 'paid', id, `${bill.name}: paga.`)
      },
    })
  }

  return (
    <View style={styles.all}>
      <View style={styles.head}>
        <BigMoney cents={due.amountCents} />
        <Txt tone={due.state === 'late' ? 'warning' : 'sub'}>{dueDetail(due, today)}</Txt>
        <Txt as="subhead" tone="sub">
          {repeatText(bill)}
        </Txt>
      </View>
      {isOpen && <Button title="Paguei, lançar o gasto" disabled={saving} onPress={pay} />}
      {isOpen && choosing && (
        <Candidates
          due={due}
          onDone={close}
          onNone={() => {
            void answer(due, 'paid', null, `${bill.name}: paga.`).then((done) => {
              if (done) close()
            })
          }}
        />
      )}
      {isOpen && !choosing && (
        <Button
          kind="quiet"
          title="Já está lançado"
          disabled={saving}
          onPress={() => {
            setChoosing(true)
          }}
        />
      )}
      {isOpen && (
        <LinkButton
          title="Neste mês não tem"
          onPress={() => {
            void answer(due, 'skipped', null, `${bill.name}: pulei este vencimento.`).then(
              (done) => {
                if (done) close()
              },
            )
          }}
        />
      )}
      {!isOpen && (
        <Button
          kind="quiet"
          title="Voltar para em aberto"
          disabled={saving}
          onPress={() => {
            void run(
              () =>
                // Reconhecida sozinha, ou marcada com a cobrança que o app reconheceria: só
                // apagar a marca faria a conta voltar a ficar paga.
                due.state === 'paid'
                  ? gateway.saveBillPayment({
                      billId: bill.id,
                      dueOn: due.dueOn,
                      status: 'open',
                      transactionId: null,
                    })
                  : gateway.deleteBillPayment(bill.id, due.dueOn),
              `${bill.name} voltou para em aberto.`,
            ).then((done) => {
              if (done) close()
            })
          }}
        />
      )}
      <View style={styles.row}>
        <LinkButton
          title="Mudar a conta"
          onPress={() => {
            open({ title: 'Mudar a conta', body: <BillForm editing={bill} /> })
          }}
        />
        <LinkButton
          danger
          title={asking ? 'Tocar de novo para excluir' : 'Excluir a conta'}
          onPress={() => {
            if (!asking) {
              setAsking(true)
              return
            }
            void remove(bill).then((done) => {
              if (done) close()
            })
          }}
        />
      </View>
    </View>
  )
}

/** Gastos perto do vencimento, os de valor mais parecido primeiro. */
function Candidates({
  due,
  onDone,
  onNone,
}: {
  due: BillDue
  onDone: () => void
  onNone: () => void
}) {
  const gateway = useLedgerGateway()
  const { payWith } = useBillActions()
  const load = useCallback(
    () => gateway.listTransactionsBetween(addDays(due.dueOn, -20), addDays(due.dueOn, 21)),
    [gateway, due.dueOn],
  )
  const { result } = useLoad(`pagou:${due.bill.id}:${due.dueOn}`, load)
  if (result === null) return <Txt tone="sub">Procurando…</Txt>
  const gap = (t: Transaction) => Math.abs(-t.amountCents - due.amountCents)
  const rows = result.ok
    ? result.value
        .filter((t) => t.amountCents < 0 && t.transferId === null)
        .sort((a, b) => gap(a) - gap(b))
        .slice(0, 5)
    : []
  return (
    <View style={styles.head}>
      <Txt as="subheadMedium" tone="sub">
        Qual destes pagou {due.bill.name}?
      </Txt>
      <Group inset={16} onGlass>
        {rows.map((t) => (
          <Row
            key={t.id}
            title={t.description}
            detail={relativeDay(t.occurredOn, due.dueOn)}
            trailing={
              <Txt as="bodyMedium" tabular>
                {formatBRL(-t.amountCents)}
              </Txt>
            }
            onPress={() => {
              void payWith(due, t).then((done) => {
                if (done) onDone()
              })
            }}
          />
        ))}
        <Row title="Nenhum, só marcar como paga" onPress={onNone} />
      </Group>
    </View>
  )
}

const styles = StyleSheet.create({
  all: { gap: 14 },
  head: { gap: 4 },
  row: { flexDirection: 'row', justifyContent: 'space-between', flexWrap: 'wrap' },
})
