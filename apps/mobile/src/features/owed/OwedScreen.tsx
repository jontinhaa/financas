/** Te devem: quem, quanto, cobrar com Pix e dar baixa, inteira ou em partes. */
import { useLedgerGateway } from '@financas/app-data/ledger/session/useLedger.ts'
import { formatBRL } from '@financas/app-data/lib/format.ts'
import { useLoad } from '@financas/app-data/lib/useLoad.ts'
import { loadOwed, type Owed, type OwedItem } from '@financas/app-data/owed/loadOwed.ts'
import { dismissedPairKey, sumCents, toLocalDate, type LocalDate } from '@financas/core'
import { useCallback, useState } from 'react'
import { StyleSheet, View } from 'react-native'

import { space } from '../../theme/tokens.ts'
import { Button, Card, Empty, Group, Row, Section } from '../../ui/blocks.tsx'
import { HandCoins } from '../../ui/icons.ts'
import { BigMoney } from '../../ui/Money.tsx'
import { PushScreen } from '../../ui/PushScreen.tsx'
import { useSheet } from '../../ui/Sheet.tsx'
import { ScreenSkeleton } from '../../ui/Skeleton.tsx'
import { Txt } from '../../ui/Txt.tsx'
import { useAction } from '../../ui/useAction.ts'
import { relativeDay } from '../ledger/days.ts'
import { Failure } from '../session/Failure.tsx'
import { ChargeForm } from './ChargeForm.tsx'
import { dismiss, readDismissed } from './dismissed.ts'
import { SettleForm } from './SettleForm.tsx'

export function OwedScreen() {
  const gateway = useLedgerGateway()
  const today = toLocalDate(new Date())
  const [dismissed, setDismissed] = useState(readDismissed)
  const load = useCallback(
    () => loadOwed(gateway, { today, dismissed }),
    [gateway, today, dismissed],
  )
  const { result, reload } = useLoad(`te-devem:${today}:${String(dismissed.size)}`, load)
  return (
    <PushScreen title="Te devem">
      {result === null && <ScreenSkeleton />}
      {result?.ok === false && <Failure error={result.error} onRetry={reload} />}
      {result?.ok === true && (
        <Ready
          owed={result.value}
          today={today}
          onDismiss={(pairs) => {
            setDismissed(dismiss(pairs))
          }}
        />
      )}
    </PushScreen>
  )
}

const expenseText = ({ expense }: OwedItem, today: LocalDate) =>
  expense === undefined
    ? 'Gasto de origem'
    : `${expense.description}, ${relativeDay(expense.occurredOn, today)}`

function Ready({
  owed,
  today,
  onDismiss,
}: {
  owed: Owed
  today: LocalDate
  onDismiss: (pairs: string[]) => void
}) {
  if (owed.people.length === 0 && owed.settled.length === 0) {
    return (
      <Section first>
        <Empty
          icon={HandCoins}
          title="Ninguém te deve nada"
          text="Pagou por alguém? Abra o gasto e toque em “Alguém vai te devolver”. A parte da pessoa deixa de contar como seu gasto."
        />
      </Section>
    )
  }
  return (
    <>
      {owed.people.length > 0 && (
        <Section first>
          <Card>
            <View>
              <Txt as="subheadMedium" tone="sub">
                Para receber
              </Txt>
              <BigMoney cents={owed.totalCents} />
            </View>
          </Card>
        </Section>
      )}
      <Suggestions owed={owed} today={today} onDismiss={onDismiss} />
      {owed.people.map((person) => (
        <Section
          key={person.name}
          title={
            person.items.length > 1
              ? `${person.name}, ${formatBRL(person.totalCents)}`
              : person.name
          }
        >
          <View style={styles.stack}>
            {person.items.map((item) => (
              <OpenItem
                key={item.reimbursement.id}
                item={item}
                incomes={owed.incomes}
                today={today}
              />
            ))}
          </View>
        </Section>
      ))}
      <Settled items={owed.settled} today={today} />
    </>
  )
}

function OpenItem({
  item,
  incomes,
  today,
}: {
  item: OwedItem
  incomes: Owed['incomes']
  today: LocalDate
}) {
  const sheet = useSheet()
  const { reimbursement: r } = item
  return (
    <Card>
      <View>
        <Txt as="number" tabular>
          {formatBRL(r.amountCents)}
        </Txt>
        <Txt as="footnote" tone="sub">
          {expenseText(item, today)}
        </Txt>
      </View>
      <View style={styles.pair}>
        <View style={styles.flex}>
          <Button
            kind="quiet"
            title="Cobrar"
            label={`Cobrar de ${r.debtorName}`}
            onPress={() => {
              sheet.open({
                title: `Cobrar de ${r.debtorName}`,
                body: <ChargeForm item={item} />,
              })
            }}
          />
        </View>
        <View style={styles.flex}>
          <Button
            title="Recebi"
            label={`Recebi de ${r.debtorName}`}
            onPress={() => {
              sheet.open({
                title: `${r.debtorName} pagou`,
                body: <SettleForm item={item} incomes={incomes} today={today} />,
              })
            }}
          />
        </View>
      </View>
    </Card>
  )
}

/** "É o Pix da Bia?": o app pergunta, a pessoa decide. */
function Suggestions({
  owed,
  today,
  onDismiss,
}: {
  owed: Owed
  today: LocalDate
  onDismiss: (pairs: string[]) => void
}) {
  const gateway = useLedgerGateway()
  const { run, saving } = useAction()
  const open = owed.people.flatMap((p) => p.items.map((i) => i.reimbursement))
  const cards = owed.suggestions.flatMap((s) => {
    const income = owed.incomes.find((t) => t.id === s.incomeId)
    const options = open.filter((r) => s.reimbursementIds.includes(r.id))
    return income === undefined || options.length === 0 ? [] : [{ income, options }]
  })
  if (cards.length + owed.parts.length === 0) return null
  return (
    <Section title="Parece que pagaram">
      <View style={styles.stack}>
        {owed.parts.map(({ reimbursement: r, income }) => {
          const left = sumCents([r.amountCents, -income.amountCents])
          return (
            <Card key={`${r.id}:${income.id}`} style={styles.ask}>
              <Txt>
                Entrou {formatBRL(income.amountCents)}, {relativeDay(income.occurredOn, today)} (
                {income.description}). Foi {r.debtorName} pagando uma parte dos{' '}
                {formatBRL(r.amountCents)}?
              </Txt>
              <Button
                title={`Sim, faltam ${formatBRL(left)}`}
                disabled={saving}
                onPress={() => {
                  void run(
                    () =>
                      gateway.receiveReimbursementPart(r.id, r.amountCents, income.amountCents, {
                        transactionId: income.id,
                      }),
                    `${r.debtorName} pagou ${formatBRL(income.amountCents)}. Faltam ${formatBRL(left)}.`,
                  )
                }}
              />
              <Button
                kind="quiet"
                title="Não é"
                label={`Não é de ${r.debtorName}`}
                onPress={() => {
                  onDismiss([dismissedPairKey(r.id, income.id)])
                }}
              />
            </Card>
          )
        })}
        {cards.map(({ income, options }) => {
          const [only] = options
          const single = options.length === 1 && only !== undefined
          return (
            <Card key={income.id} style={styles.ask}>
              <Txt>
                Entrou {formatBRL(income.amountCents)}, {relativeDay(income.occurredOn, today)} (
                {income.description}). {single ? `É de ${only.debtorName}?` : 'De quem é?'}
              </Txt>
              {options.map((r) => (
                <Button
                  key={r.id}
                  title={single ? 'Sim, foi pago' : r.debtorName}
                  label={`Sim: ${r.debtorName} pagou ${formatBRL(r.amountCents)}`}
                  disabled={saving}
                  onPress={() => {
                    void run(
                      () => gateway.settleReimbursement(r.id, { transactionId: income.id }),
                      `${r.debtorName} te pagou ${formatBRL(r.amountCents)}.`,
                      () => gateway.reopenReimbursement(r.id),
                    )
                  }}
                />
              ))}
              <Button
                kind="quiet"
                title={single ? 'Não é' : 'De nenhum'}
                onPress={() => {
                  onDismiss(options.map((r) => dismissedPairKey(r.id, income.id)))
                }}
              />
            </Card>
          )
        })}
      </View>
    </Section>
  )
}

function Settled({ items, today }: { items: readonly OwedItem[]; today: LocalDate }) {
  const gateway = useLedgerGateway()
  const { run } = useAction()
  if (items.length === 0) return null
  return (
    <Section title="Recebidos">
      <Group inset={16}>
        {items.map((item) => {
          const { reimbursement: r } = item
          return (
            <Row
              key={r.id}
              title={`${r.debtorName}, ${formatBRL(r.amountCents)}`}
              detail={`${r.settledOn === null ? '' : relativeDay(r.settledOn, today)}${item.income === undefined ? ', por fora' : ''}. ${expenseText(item, today)}`}
              label={`${r.debtorName} pagou ${formatBRL(r.amountCents)}. Toque para reabrir`}
              trailing={
                <Txt as="subheadMedium" tone="link">
                  Reabrir
                </Txt>
              }
              onPress={() => {
                void run(
                  () => gateway.reopenReimbursement(r.id),
                  `${r.debtorName} voltou a te dever ${formatBRL(r.amountCents)}.`,
                )
              }}
            />
          )
        })}
      </Group>
    </Section>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  stack: { gap: space.gap },
  ask: { gap: 12 },
  pair: { flexDirection: 'row', gap: space.gap, marginTop: 14 },
})
