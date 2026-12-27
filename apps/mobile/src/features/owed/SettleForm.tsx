/** "Recebi": a entrada que chegou ou dinheiro na mão. Valor menor vira baixa de uma parte. */
import type { Transaction } from '@financas/app-data/ledger/domain/types.ts'
import { useLedgerGateway } from '@financas/app-data/ledger/session/useLedger.ts'
import { formatBRL } from '@financas/app-data/lib/format.ts'
import { likelyIncomes, type OwedItem } from '@financas/app-data/owed/loadOwed.ts'
import type { Cents, LocalDate } from '@financas/core'
import { useState } from 'react'
import { StyleSheet, View } from 'react-native'

import { Button, Group, LinkButton, Row } from '../../ui/blocks.tsx'
import { MoneyField } from '../../ui/MoneyField.tsx'
import { useSheet } from '../../ui/Sheet.tsx'
import { Txt } from '../../ui/Txt.tsx'
import { useAction } from '../../ui/useAction.ts'
import { relativeDay } from '../ledger/days.ts'

const SHOWN = 5

export function SettleForm({
  item,
  incomes,
  today,
}: {
  item: OwedItem
  incomes: readonly Transaction[]
  today: LocalDate
}) {
  const { reimbursement: r } = item
  const gateway = useLedgerGateway()
  const { close } = useSheet()
  const { run, saving } = useAction()
  const [cash, setCash] = useState(incomes.length === 0)
  const [cents, setCents] = useState<Cents>(r.amountCents)
  const [asking, setAsking] = useState(false)

  const settle = (by: { transactionId: string } | { on: LocalDate }, received: Cents) => {
    const whole = received >= r.amountCents
    void run(
      () =>
        whole
          ? gateway.settleReimbursement(r.id, by)
          : gateway.receiveReimbursementPart(r.id, r.amountCents, received, by),
      whole
        ? `${r.debtorName} te pagou ${formatBRL(r.amountCents)}.`
        : `${r.debtorName} pagou ${formatBRL(received)}. Faltam ${formatBRL(r.amountCents - received)}.`,
      whole ? () => gateway.reopenReimbursement(r.id) : undefined,
    ).then((done) => {
      if (done) close()
    })
  }

  if (cash) {
    return (
      <View style={styles.form}>
        <MoneyField label="Quanto recebeu" cents={cents} onChange={setCents} />
        <Txt as="footnote" tone="sub">
          {cents > 0 && cents < r.amountCents
            ? `Ficam faltando ${formatBRL(r.amountCents - cents)}.`
            : `A dívida é de ${formatBRL(r.amountCents)}.`}
        </Txt>
        <Button
          title="Marcar como recebido"
          disabled={saving || cents === 0}
          onPress={() => {
            settle({ on: today }, cents)
          }}
        />
        {incomes.length > 0 && (
          <LinkButton
            title="Chegou na conta"
            onPress={() => {
              setCash(false)
            }}
          />
        )}
      </View>
    )
  }
  return (
    <View style={styles.form}>
      <Txt tone="sub">
        Qual entrada é a de {r.debtorName}? Se for menor que {formatBRL(r.amountCents)}, o resto
        continua em aberto.
      </Txt>
      <Group inset={16} onGlass>
        {likelyIncomes(r, incomes)
          .slice(0, SHOWN)
          .map((t) => (
            <Row
              key={t.id}
              title={t.description}
              detail={relativeDay(t.occurredOn, today)}
              trailing={
                <Txt as="bodyMedium" tone="income" tabular>
                  {formatBRL(t.amountCents)}
                </Txt>
              }
              onPress={() => {
                settle({ transactionId: t.id }, Math.min(t.amountCents, r.amountCents))
              }}
            />
          ))}
      </Group>
      <Button
        kind="quiet"
        title="Foi em dinheiro, por fora"
        onPress={() => {
          setCash(true)
        }}
      />
      <LinkButton
        danger={asking}
        title={asking ? 'Tocar de novo: volta a contar como seu gasto' : 'Não vai mais pagar'}
        onPress={() => {
          if (!asking) {
            setAsking(true)
            return
          }
          void run(
            () => gateway.deleteReimbursement(r.id),
            `${formatBRL(r.amountCents)} voltaram a contar como seu gasto.`,
            () =>
              gateway.createReimbursement({
                expenseTransactionId: r.expenseTransactionId,
                debtorName: r.debtorName,
                amountCents: r.amountCents,
              }),
          ).then((done) => {
            if (done) close()
          })
        }}
      />
    </View>
  )
}

const styles = StyleSheet.create({ form: { gap: 14 } })
