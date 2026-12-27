import { LEDGER_ERROR_MESSAGES } from '@financas/app-data/ledger/domain/errors.ts'
import { formatSignedBRL } from '@financas/app-data/lib/format.ts'
import { rowsOf, type PendingEntry } from '@financas/app-data/offline/queue.ts'
import { sumCents, toLocalDate } from '@financas/core'
import { StyleSheet, View } from 'react-native'
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated'

import { color, motion, space } from '../../theme/tokens.ts'
import { Button, Card, LinkButton } from '../../ui/blocks.tsx'
import { CloudOff, TriangleAlert } from '../../ui/icons.ts'
import { Press } from '../../ui/Press.tsx'
import { useSheet } from '../../ui/Sheet.tsx'
import { Txt } from '../../ui/Txt.tsx'
import { relativeDay } from '../ledger/days.ts'
import { useLocalLedger, useSyncStatus } from './LedgerDoor.tsx'
import { syncNote } from './texts.ts'

/** Só aparece quando há algo a dizer: sem rede, ou lançamento que não subiu. */
export function SyncNote() {
  const status = useSyncStatus()
  const sheet = useSheet()
  const note = syncNote(status, new Date())
  if (note === null) return null
  const Icon = note.tone === 'warning' ? TriangleAlert : CloudOff
  return (
    <Animated.View
      entering={FadeIn.duration(motion.quick)}
      exiting={FadeOut.duration(motion.quick)}
      style={styles.wrap}
    >
      <Press
        style={styles.note}
        accessibilityLiveRegion="polite"
        onPress={() => {
          sheet.open({ title: 'Envio dos lançamentos', body: <PendingList /> })
        }}
      >
        <Icon size={16} color={note.tone === 'warning' ? color.warning : color.sub} />
        <Txt as="footnote" tone={note.tone === 'warning' ? 'ink' : 'sub'} style={styles.text}>
          {note.text}
        </Txt>
      </Press>
    </Animated.View>
  )
}

export function PendingList() {
  const { pending, waitingBills, offline } = useSyncStatus()
  const ledger = useLocalLedger()
  return (
    <View style={styles.list}>
      <Txt tone="sub">
        {pending.length + waitingBills === 0
          ? 'Nada esperando. O que você lançar sem internet fica guardado aqui e sobe sozinho.'
          : offline
            ? 'Está guardado neste celular e sobe sozinho quando a internet voltar.'
            : 'Está guardado neste celular. O envio tenta de novo sozinho.'}
      </Txt>
      {pending.map((entry) => (
        <PendingCard key={entry.key} entry={entry} />
      ))}
      {waitingBills > 0 && (
        <Txt as="footnote" tone="sub">
          {waitingBills === 1
            ? 'E 1 conta que você marcou.'
            : `E ${String(waitingBills)} contas que você marcou.`}
        </Txt>
      )}
      <Button title="Tentar agora" kind="quiet" onPress={() => void ledger.sync()} />
    </View>
  )
}

function PendingCard({ entry }: { entry: PendingEntry }) {
  const ledger = useLocalLedger()
  const rows = rowsOf(entry)
  const [first] = rows
  if (first === undefined) return null
  const total =
    entry.action.kind === 'transfer'
      ? entry.action.input.amountCents
      : sumCents(rows.map((r) => r.amountCents))
  return (
    <Card style={styles.card}>
      <View style={styles.head}>
        <Txt as="bodyMedium" style={styles.text} numberOfLines={1}>
          {first.description}
        </Txt>
        <Txt as="bodyMedium" tabular>
          {formatSignedBRL(total)}
        </Txt>
      </View>
      <Txt as="footnote" tone={entry.refused === null ? 'sub' : 'expenseText'}>
        {entry.refused === null
          ? `${relativeDay(first.occurredOn, toLocalDate(new Date()))} · aguardando envio`
          : LEDGER_ERROR_MESSAGES[entry.refused]}
      </Txt>
      {entry.refused !== null && (
        <View style={styles.actions}>
          <LinkButton title="Tentar de novo" onPress={() => void ledger.retryPending(entry.key)} />
          <LinkButton
            title="Descartar"
            onPress={() => void ledger.cancelCreate(entry.action.kind, entry.key)}
          />
        </View>
      )}
    </Card>
  )
}

const styles = StyleSheet.create({
  wrap: { paddingHorizontal: space.gutter, marginBottom: 14 },
  note: {
    minHeight: space.touch,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 18,
    backgroundColor: color.card,
  },
  text: { flex: 1 },
  list: { gap: 12 },
  card: { gap: 4, backgroundColor: color.onGlass },
  head: { flexDirection: 'row', gap: 12 },
  actions: { flexDirection: 'row', justifyContent: 'space-between' },
})
