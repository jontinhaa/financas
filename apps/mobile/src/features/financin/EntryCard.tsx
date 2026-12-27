/** O lançamento que o Financin leu: confere, ajusta e só então grava. */
import type { EntryDraft } from '@financas/app-data/entry/entryDraft.ts'
import { draftOfEntry, type PhraseStart } from '@financas/app-data/entry/fromPhrase.ts'
import type { ChatMessage } from '@financas/app-data/financin/session/financinContext.ts'
import { useFinancin } from '@financas/app-data/financin/session/useFinancin.ts'
import { categoryLabel } from '@financas/app-data/ledger/domain/categoryTree.ts'
import { useLedgerData } from '@financas/app-data/ledger/session/useLedger.ts'
import { formatBRL } from '@financas/app-data/lib/format.ts'
import { toLocalDate } from '@financas/core'
import { useEffect, useRef } from 'react'
import { StyleSheet, View } from 'react-native'
import Animated, { FadeIn, LinearTransition } from 'react-native-reanimated'

import { color, motion, space } from '../../theme/tokens.ts'
import { Button, Row, Tile } from '../../ui/blocks.tsx'
import { haptic } from '../../ui/haptics.ts'
import { ArrowLeftRight, CircleCheck } from '../../ui/icons.ts'
import { RowMoney } from '../../ui/Money.tsx'
import { Press } from '../../ui/Press.tsx'
import { Txt } from '../../ui/Txt.tsx'
import { useOpenEntry } from '../entry/useOpenEntry.tsx'
import { lookOf } from '../ledger/categoryLook.ts'
import { relativeDay } from '../ledger/days.ts'

type EntryMessage = Extract<ChatMessage, { kind: 'entry' }>
type TextMessage = Extract<ChatMessage, { kind: 'text' }>

/** "Alimentação · Inter · ontem": o que mais importa conferir. */
function useDetail(draft: Partial<EntryDraft>): string {
  const { accounts, categories } = useLedgerData()
  const today = toLocalDate(new Date())
  const nameOf = (id: string | null | undefined) => accounts.find((a) => a.id === id)?.name
  const category = categories.find((c) => c.id === draft.categoryId)
  const parts =
    draft.kind === 'transfer'
      ? [
          `${nameOf(draft.accountId) ?? 'escolha a conta'} para ${nameOf(draft.toAccountId) ?? 'escolha o destino'}`,
        ]
      : [
          category === undefined ? 'Sem categoria' : categoryLabel(category, categories),
          nameOf(draft.accountId) ?? 'escolha a conta',
        ]
  if (draft.installments !== undefined && draft.installments > 1) {
    parts.push(`${String(draft.installments)}×`)
  }
  if (draft.occurredOn !== undefined && draft.occurredOn !== today) {
    parts.push(relativeDay(draft.occurredOn, today))
  }
  return parts.join(' · ')
}

/** Antes de gravar o valor aparece sempre: é o que a pessoa tem de conferir. */
function Preview({ draft, reveal }: { draft: Partial<EntryDraft>; reveal: boolean }) {
  const { categories } = useLedgerData()
  const detail = useDetail(draft)
  const look = lookOf(categories.find((c) => c.id === draft.categoryId) ?? null)
  const transfer = draft.kind === 'transfer'
  const title =
    draft.description !== undefined && draft.description !== ''
      ? draft.description
      : transfer
        ? 'Transferência'
        : 'Sem descrição'
  const cents = draft.kind === 'expense' ? -(draft.cents ?? 0) : (draft.cents ?? 0)
  return (
    <View style={styles.preview}>
      <Row
        leading={
          <Tile
            icon={transfer ? ArrowLeftRight : look.icon}
            tint={transfer ? color.sub : look.tint}
          />
        }
        title={title}
        titleLines={2}
        detail={detail}
        detailLines={2}
        trailing={<RowMoney cents={cents} reveal={reveal} />}
      />
    </View>
  )
}

function Done({ onUndo }: { onUndo?: () => void }) {
  return (
    <Animated.View
      entering={FadeIn.duration(motion.quick)}
      style={styles.done}
      accessibilityLiveRegion="polite"
    >
      <CircleCheck size={20} color={color.income} />
      <Txt as="subheadMedium" style={styles.flex}>
        Lançado
      </Txt>
      {onUndo !== undefined && (
        <Press style={styles.undo} accessibilityLabel="Desfazer o lançamento" onPress={onUndo}>
          <Txt as="subheadMedium" tone="link">
            Desfazer
          </Txt>
        </Press>
      )}
    </Animated.View>
  )
}

export function EntryCard({ message }: { message: EntryMessage }) {
  const { saveEntry, discardEntry, noteSaved, undoEntry } = useFinancin()
  const openEntry = useOpenEntry()
  const draft = draftOfEntry(message.entry)
  const { status } = message

  // A vibração confirma o que gravou aqui, não o que já estava gravado ao abrir.
  const before = useRef(status)
  useEffect(() => {
    if (before.current === 'saving' && status === 'saved') haptic.done()
    if (before.current === 'saving' && status === 'pending') haptic.reject()
    before.current = status
  }, [status])

  return (
    <Animated.View layout={LinearTransition} style={styles.card}>
      <Preview draft={draft} reveal={status === 'pending' || status === 'saving'} />
      {message.byAi && (status === 'pending' || status === 'saving') && (
        <Txt as="footnote" tone="sub" style={styles.pad}>
          Li com a ajuda da IA. Confira antes de lançar.
        </Txt>
      )}
      {message.error !== null && (
        <Txt
          as="footnote"
          tone="expenseText"
          style={styles.pad}
          accessibilityLiveRegion="assertive"
        >
          {message.error}
        </Txt>
      )}
      {status === 'saved' && (
        <Done
          {...(message.savedId !== null && {
            onUndo: () => {
              undoEntry(message.id)
            },
          })}
        />
      )}
      {status === 'discarded' && (
        <Txt as="subhead" tone="sub" style={styles.closed}>
          Descartado. Nada ficou gravado.
        </Txt>
      )}
      {(status === 'pending' || status === 'saving') && (
        <View style={styles.buttons}>
          <Button
            title={status === 'saving' ? 'Salvando…' : 'Lançar'}
            label={`Lançar ${message.entry.description}, ${formatBRL(Math.abs(message.entry.amountCents))}`}
            disabled={status === 'saving'}
            onPress={() => {
              saveEntry(message.id)
            }}
          />
          <View style={styles.two}>
            <View style={styles.flex}>
              <Button
                title="Descartar"
                kind="quiet"
                disabled={status === 'saving'}
                onPress={() => {
                  discardEntry(message.id)
                }}
              />
            </View>
            <View style={styles.flex}>
              <Button
                title="Ajustar"
                kind="quiet"
                disabled={status === 'saving'}
                onPress={() => {
                  openEntry({
                    start: draft,
                    onSaved: () => {
                      noteSaved(message.id)
                    },
                  })
                }}
              />
            </View>
          </View>
        </View>
      )}
    </Animated.View>
  )
}

/** Quase pronto: transferência, fatura, parcelas, data à frente ou conta por escolher. */
export function StartCard({ message, start }: { message: TextMessage; start: PhraseStart }) {
  const { noteSaved } = useFinancin()
  const openEntry = useOpenEntry()
  return (
    <Animated.View layout={LinearTransition} style={styles.card}>
      <Txt style={styles.intro} accessibilityLiveRegion="polite">
        {start.text}
      </Txt>
      <Preview draft={start.draft} reveal={false} />
      {message.done === true ? (
        <Done />
      ) : (
        <View style={styles.buttons}>
          <Button
            title="Conferir e lançar"
            onPress={() => {
              openEntry({
                start: start.draft,
                onSaved: () => {
                  noteSaved(message.id)
                },
              })
            }}
          />
        </View>
      )}
    </Animated.View>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  card: {
    alignSelf: 'stretch',
    borderRadius: 22,
    borderBottomLeftRadius: 8,
    backgroundColor: color.card,
    overflow: 'hidden',
  },
  preview: { paddingTop: 2 },
  intro: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 4 },
  pad: { paddingHorizontal: 16, paddingBottom: 8 },
  closed: { paddingHorizontal: 16, paddingBottom: 14 },
  buttons: { gap: 8, padding: 12, paddingTop: 4 },
  two: { flexDirection: 'row', gap: 8 },
  done: {
    minHeight: space.touch,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingLeft: 16,
    paddingBottom: 4,
  },
  undo: { minHeight: space.touch, paddingHorizontal: 16, justifyContent: 'center' },
})
