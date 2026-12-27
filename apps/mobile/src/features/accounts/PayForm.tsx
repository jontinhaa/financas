/** Registrar o pagamento da fatura: sai de uma conta e entra no cartão, sem contar como gasto. */
import type { CardAccount } from '@financas/app-data/card/session/useCardEntries.ts'
import { LEDGER_ERROR_MESSAGES } from '@financas/app-data/ledger/domain/errors.ts'
import { useLedgerData, useLedgerGateway } from '@financas/app-data/ledger/session/useLedger.ts'
import { formatBRL } from '@financas/app-data/lib/format.ts'
import { toLocalDate, type Cents } from '@financas/core'
import { useRef, useState } from 'react'
import { StyleSheet, View } from 'react-native'

import { space } from '../../theme/tokens.ts'
import { Button } from '../../ui/blocks.tsx'
import { CalendarPicker } from '../../ui/CalendarPicker.tsx'
import { Chip, ChipRow } from '../../ui/Chip.tsx'
import { haptic } from '../../ui/haptics.ts'
import { Calendar } from '../../ui/icons.ts'
import { AmountDisplay, Keypad } from '../../ui/Keypad.tsx'
import { useSheet, useUnsaved } from '../../ui/Sheet.tsx'
import { useToast } from '../../ui/Toast.tsx'
import { Txt } from '../../ui/Txt.tsx'
import { AccountPicker } from '../entry/pickers.tsx'
import { SubPage } from '../entry/EntryForm.tsx'
import { relativeDay } from '../ledger/days.ts'
import { ACCOUNT_LOOKS } from './looks.ts'

export function PayForm({ card, suggestedCents }: { card: CardAccount; suggestedCents: Cents }) {
  const gateway = useLedgerGateway()
  const { accounts } = useLedgerData()
  const { close } = useSheet()
  const toast = useToast()
  const today = toLocalDate(new Date())
  const [key] = useState(() => crypto.randomUUID())
  const sources = accounts.filter((a) => a.archivedAt === null && a.kind !== 'credit_card')
  const [cents, setCents] = useState(suggestedCents)
  const [fromId, setFromId] = useState(sources[0]?.id ?? '')
  const [on, setOn] = useState(today)
  const [page, setPage] = useState<'form' | 'account' | 'date'>('form')
  const [problem, setProblem] = useState<string | null>(null)
  useUnsaved([cents, fromId, on])
  const [saving, setSaving] = useState(false)
  const busy = useRef(false)
  const from = sources.find((a) => a.id === fromId)
  const back = () => {
    setPage('form')
  }

  if (from === undefined) {
    return (
      <View style={styles.empty}>
        <Txt align="center">Cadastre antes a conta de onde sai o pagamento.</Txt>
      </View>
    )
  }
  if (page === 'account') {
    return (
      <SubPage title="Sai de" onBack={back}>
        <AccountPicker
          accounts={sources}
          value={fromId}
          onChange={(id) => {
            setFromId(id)
            back()
          }}
        />
      </SubPage>
    )
  }
  if (page === 'date') {
    return (
      <SubPage title="Data" onBack={back}>
        <CalendarPicker
          value={on}
          today={today}
          onChange={(date) => {
            setOn(date)
            back()
          }}
        />
      </SubPage>
    )
  }

  const submit = async () => {
    if (busy.current) return
    if (cents === 0) {
      haptic.reject()
      setProblem('Digite o valor.')
      return
    }
    busy.current = true
    setSaving(true)
    const result = await gateway.createTransfer(
      {
        fromAccountId: fromId,
        toAccountId: card.id,
        amountCents: cents,
        occurredOn: on,
        description: `Pagamento da fatura ${card.name}`,
      },
      key,
    )
    busy.current = false
    setSaving(false)
    if (!result.ok) {
      haptic.reject()
      setProblem(LEDGER_ERROR_MESSAGES[result.error])
      return
    }
    haptic.done()
    close()
    toast({
      text: `Pagamento de ${formatBRL(cents)} registrado.`,
      undo: () => {
        void gateway.cancelCreate('transfer', key).then((undone) => {
          if (!undone.ok) toast({ tone: 'problem', text: LEDGER_ERROR_MESSAGES[undone.error] })
        })
      },
    })
  }

  return (
    <View style={styles.form}>
      <AmountDisplay cents={cents} />
      <ChipRow>
        <Chip
          title={`Sai de ${from.name}`}
          icon={ACCOUNT_LOOKS[from.kind].icon}
          tint={ACCOUNT_LOOKS[from.kind].tint}
          onPress={() => {
            setPage('account')
          }}
        />
        <Chip
          title={on === today ? 'Hoje' : relativeDay(on, today)}
          icon={Calendar}
          onPress={() => {
            setPage('date')
          }}
        />
        {cents !== suggestedCents && suggestedCents > 0 && (
          <Chip
            title={`Total: ${formatBRL(suggestedCents)}`}
            onPress={() => {
              setCents(suggestedCents)
            }}
          />
        )}
      </ChipRow>
      <View style={styles.gutter}>
        <Keypad
          cents={cents}
          onChange={(next) => {
            setProblem(null)
            setCents(next)
          }}
        />
      </View>
      <View style={[styles.gutter, styles.footer]}>
        <Txt as="footnote" tone={problem === null ? 'sub' : 'expenseText'} align="center">
          {problem ??
            'Isto só anota o pagamento. O dinheiro sai pelo app do banco, e as compras não contam de novo.'}
        </Txt>
        <Button
          title={saving ? 'Registrando…' : 'Registrar pagamento'}
          disabled={saving}
          onPress={() => void submit()}
        />
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  form: { gap: 12 },
  gutter: { paddingHorizontal: space.gutter },
  footer: { gap: 10 },
  empty: { padding: 24 },
})
