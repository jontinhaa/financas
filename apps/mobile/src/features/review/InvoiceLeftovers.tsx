/** Linhas da fatura do Inter que esperam a pessoa (ADR 0051): não somam até ela responder. */
import { useLedgerData, useLedgerGateway } from '@financas/app-data/ledger/session/useLedger.ts'
import { useLoad } from '@financas/app-data/lib/useLoad.ts'
import {
  answeredText,
  leftoverText,
  leftoverTitle,
  unreadText,
  type InvoiceLeftovers as Leftovers,
  type InvoiceLine,
} from '@financas/app-data/review/leftovers.ts'
import { toLocalDate } from '@financas/core'
import { useCallback } from 'react'
import { StyleSheet, View } from 'react-native'
import Animated, { FadeOutLeft, LinearTransition } from 'react-native-reanimated'

import { chart, motion, space } from '../../theme/tokens.ts'
import { Button, Card, Tile } from '../../ui/blocks.tsx'
import { CreditCard } from '../../ui/icons.ts'
import { RowMoney } from '../../ui/Money.tsx'
import { Txt } from '../../ui/Txt.tsx'
import { useAction } from '../../ui/useAction.ts'
import { relativeDay } from '../ledger/days.ts'

/** null = ainda sem resposta, ou o banco ainda não tem a fatura automática. */
export function useInvoiceLeftovers(): Leftovers | null {
  const gateway = useLedgerGateway()
  const load = useCallback(() => gateway.getInvoiceLeftovers(), [gateway])
  const { result } = useLoad('linhas-da-fatura', load)
  return result?.ok === true ? result.value : null
}

export function InvoiceLeftovers({ left }: { left: Leftovers }) {
  const gateway = useLedgerGateway()
  const { run, saving } = useAction()
  if (left.lines.length + left.unread.length === 0) return null
  return (
    <View style={styles.list}>
      {left.unread.map((invoice) => (
        <Card key={invoice.msg} style={styles.card}>
          <Txt as="subhead">{unreadText(invoice)}</Txt>
          <Button
            title="Já conferi"
            kind="quiet"
            disabled={saving}
            onPress={() => void run(() => gateway.checkInvoice(invoice.msg), 'Certo.')}
          />
        </Card>
      ))}
      {left.lines.map((line) => (
        <Animated.View
          key={`${line.msg}:${String(line.order)}`}
          layout={LinearTransition.springify().damping(28).stiffness(260)}
          exiting={FadeOutLeft.duration(motion.quick)}
        >
          <Line
            line={line}
            busy={saving}
            onAnswer={(answer) =>
              void run(
                () => gateway.settleInvoiceLine(line, answer, line.twin?.id),
                answeredText(line, answer),
              )
            }
          />
        </Animated.View>
      ))}
    </View>
  )
}

function Line({
  line,
  busy,
  onAnswer,
}: {
  line: InvoiceLine
  busy: boolean
  onAnswer: (answer: 'same' | 'post' | 'skip') => void
}) {
  const [yes, no] =
    line.twin === null
      ? ([
          { title: 'Lançar', answer: 'post' },
          { title: 'Deixar de fora', answer: 'skip' },
        ] as const)
      : ([
          { title: 'É a mesma', answer: 'same' },
          { title: 'É outra', answer: 'post' },
        ] as const)
  const title = leftoverTitle(line)
  const { accounts } = useLedgerData()
  const cards = accounts.filter((a) => a.archivedAt === null && a.kind === 'credit_card')
  // O nome que a pessoa deu ao cartão; a fatura automática só existe para o do Inter.
  const card = (cards.find((a) => /\binter\b/i.test(a.name)) ?? cards[0])?.name ?? 'do Inter'
  return (
    <Card style={styles.card}>
      <View style={styles.head}>
        <Tile icon={CreditCard} tint={chart[0]} />
        <View style={styles.flex}>
          <Txt as="bodyMedium">{title}</Txt>
          <Txt as="footnote" tone="sub">
            {line.occurredOn === null
              ? `Fatura ${card}`
              : `${relativeDay(line.occurredOn, toLocalDate(new Date()))} · fatura ${card}`}
          </Txt>
        </View>
        <RowMoney cents={line.amountCents} />
      </View>
      <Txt as="subhead">{leftoverText(line)}</Txt>
      <View style={styles.pair}>
        {[yes, no].map(({ title: name, answer }) => (
          <View key={answer} style={styles.flex}>
            <Button
              title={name}
              label={`${name}: ${title}`}
              disabled={busy}
              onPress={() => {
                onAnswer(answer)
              }}
              {...(answer === no.answer && { kind: 'quiet' as const })}
            />
          </View>
        ))}
      </View>
    </Card>
  )
}

const styles = StyleSheet.create({
  list: { paddingHorizontal: space.gutter, gap: space.gap, marginBottom: space.gap },
  card: { gap: 14 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  flex: { flex: 1 },
  pair: { flexDirection: 'row', gap: 8 },
})
