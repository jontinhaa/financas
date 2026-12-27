import { findOtherLeg, turnIntoTransfer } from '@financas/app-data/entry/pairTransfer.ts'
import { LEDGER_ERROR_MESSAGES } from '@financas/app-data/ledger/domain/errors.ts'
import type { Transaction } from '@financas/app-data/ledger/domain/types.ts'
import { useLedgerData, useLedgerGateway } from '@financas/app-data/ledger/session/useLedger.ts'
import { useLoad } from '@financas/app-data/lib/useLoad.ts'
import { toLocalDate } from '@financas/core'
import { useCallback, useRef, useState } from 'react'
import { StyleSheet, View } from 'react-native'

import { Button } from '../../ui/blocks.tsx'
import { haptic } from '../../ui/haptics.ts'
import { useSheet } from '../../ui/Sheet.tsx'
import { useToast } from '../../ui/Toast.tsx'
import { Txt } from '../../ui/Txt.tsx'
import { AccountPicker } from '../entry/pickers.tsx'
import { relativeDay } from './days.ts'

/** O gasto que era só dinheiro andando: escolhe a outra conta, e o app acha ou cria a outra ponta. */
export function PairForm({ transaction: t }: { transaction: Transaction }) {
  const gateway = useLedgerGateway()
  const { accounts } = useLedgerData()
  const { close } = useSheet()
  const toast = useToast()
  const [key] = useState(() => crypto.randomUUID())
  const [accountId, setAccountId] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const busy = useRef(false)
  const others = accounts.filter((a) => a.archivedAt === null && a.id !== t.accountId)
  const load = useCallback(
    () => gateway.listAccountTransactions(accountId === null ? [] : [accountId]),
    [gateway, accountId],
  )
  const { result } = useLoad(`par:${accountId ?? ''}`, load)
  const rows = accountId !== null && result?.ok === true ? result.value : null
  const other = accountId === null || rows === null ? null : findOtherLeg(rows, t, accountId)
  const name = accounts.find((a) => a.id === accountId)?.name ?? ''
  const today = toLocalDate(new Date())

  const submit = async () => {
    if (busy.current || accountId === null || rows === null) return
    busy.current = true
    setSaving(true)
    const done = await turnIntoTransfer(gateway, { transaction: t, accountId, other, key })
    busy.current = false
    setSaving(false)
    if (!done.ok) {
      haptic.reject()
      toast({ tone: 'problem', text: LEDGER_ERROR_MESSAGES[done.error] })
      return
    }
    haptic.done()
    close()
    toast({ text: 'Virou transferência. Não conta mais como gasto nem receita.' })
  }

  return (
    <View style={styles.form}>
      <Txt tone="sub">
        {t.amountCents < 0 ? 'Para qual conta sua foi o dinheiro?' : 'De qual conta sua ele veio?'}
      </Txt>
      <AccountPicker accounts={others} value={accountId} onChange={setAccountId} />
      {rows !== null && (
        <Txt>
          {other === null
            ? `Não achei a outra ponta em ${name}, então o app cria uma, na mesma data.`
            : `Achei em ${name}: ${other.description}, ${relativeDay(other.occurredOn, today)}. As duas viram uma transferência só.`}
        </Txt>
      )}
      <Button
        title={saving ? 'Juntando…' : 'Virar transferência'}
        disabled={saving || rows === null}
        onPress={() => void submit()}
      />
    </View>
  )
}

const styles = StyleSheet.create({ form: { gap: 14 } })
