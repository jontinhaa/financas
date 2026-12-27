/** "Alguém vai te devolver": a parte da pessoa deixa de contar como seu gasto. */
import type { Transaction } from '@financas/app-data/ledger/domain/types.ts'
import { useLedgerGateway } from '@financas/app-data/ledger/session/useLedger.ts'
import { formatBRL } from '@financas/app-data/lib/format.ts'
import { useLoad } from '@financas/app-data/lib/useLoad.ts'
import { DEBTOR_NAME_MAX_LENGTH, sumCents } from '@financas/core'
import { useCallback, useState } from 'react'
import { StyleSheet, View } from 'react-native'

import { Button } from '../../ui/blocks.tsx'
import { Chip } from '../../ui/Chip.tsx'
import { Field } from '../../ui/Field.tsx'
import { MoneyField } from '../../ui/MoneyField.tsx'
import { useSheet, useUnsaved } from '../../ui/Sheet.tsx'
import { Txt } from '../../ui/Txt.tsx'
import { useAction } from '../../ui/useAction.ts'

export function OwedForm({ expense }: { expense: Transaction }) {
  const gateway = useLedgerGateway()
  const { close } = useSheet()
  const { run, saving } = useAction()
  const [name, setName] = useState('')
  const [cents, setCents] = useState(0)
  const [problem, setProblem] = useState<{ field: 'name' | 'amount'; text: string } | null>(null)
  useUnsaved([name, cents])
  const load = useCallback(() => gateway.listReimbursements(), [gateway])
  const { result } = useLoad(`devolver:${expense.id}`, load)
  const mine =
    result?.ok === true ? result.value.filter((r) => r.expenseTransactionId === expense.id) : []
  const left = sumCents([-expense.amountCents, ...mine.map((r) => -r.amountCents)])
  const people = [
    ...new Set(result?.ok === true ? result.value.map((r) => r.debtorName.trim()) : []),
  ].slice(0, 5)
  const parts = [2, 3, 4].map((n) => ({ n, cents: Math.floor(-expense.amountCents / n) }))
  const submit = () => {
    if (name.trim() === '') {
      setProblem({ field: 'name', text: 'Diga quem vai devolver.' })
      return
    }
    if (cents === 0 || cents > left) {
      setProblem({ field: 'amount', text: `O valor vai até ${formatBRL(left)}.` })
      return
    }
    void run(
      () =>
        gateway.createReimbursement({
          expenseTransactionId: expense.id,
          debtorName: name.trim(),
          amountCents: cents,
        }),
      `${name.trim()} te deve ${formatBRL(cents)}.`,
    ).then((done) => {
      if (done) close()
    })
  }
  return (
    <View style={styles.form}>
      {mine.length > 0 && (
        <Txt tone="sub">
          Já anotado aqui:{' '}
          {mine.map((r) => `${r.debtorName}, ${formatBRL(r.amountCents)}`).join('; ')}.
        </Txt>
      )}
      <Field
        label="Quem"
        value={name}
        maxLength={DEBTOR_NAME_MAX_LENGTH}
        onChangeText={(text) => {
          setProblem(null)
          setName(text)
        }}
        {...(problem?.field === 'name' && { error: problem.text })}
      />
      {people.length > 0 && (
        <View style={styles.wrap}>
          {people.map((person) => (
            <Chip
              key={person}
              title={person}
              selected={person === name}
              onPress={() => {
                setProblem(null)
                setName(person)
              }}
            />
          ))}
        </View>
      )}
      <MoneyField
        label="Quanto"
        cents={cents}
        onChange={(next) => {
          setProblem(null)
          setCents(next)
        }}
        {...(problem?.field === 'amount' && { error: problem.text })}
      />
      <View style={styles.wrap}>
        {parts.map((p) => (
          <Chip
            key={p.n}
            title={`Dividir por ${String(p.n)}`}
            selected={cents === p.cents}
            onPress={() => {
              setProblem(null)
              setCents(p.cents)
            }}
          />
        ))}
      </View>
      <Button
        title={saving ? 'Salvando…' : 'Anotar'}
        disabled={saving || result === null || left <= 0}
        onPress={submit}
      />
    </View>
  )
}

const styles = StyleSheet.create({
  form: { gap: 14 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
})
