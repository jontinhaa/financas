/**
 * Lançar em poucos toques: valor primeiro, o resto o app completa. O que a
 * pessoa repete aparece pronto, e a categoria vem da última vez no mesmo lugar.
 */
import {
  draftDescription,
  draftIssue,
  saveEditedEntry,
  saveNewEntry,
  type EntryDraft,
  type EntryKind,
} from '@financas/app-data/entry/entryDraft.ts'
import { lastAccount } from '@financas/app-data/entry/fromPhrase.ts'
import { categoryLabel } from '@financas/app-data/ledger/domain/categoryTree.ts'
import { LEDGER_ERROR_MESSAGES } from '@financas/app-data/ledger/domain/errors.ts'
import type { Transaction } from '@financas/app-data/ledger/domain/types.ts'
import { useLedgerData, useLedgerGateway } from '@financas/app-data/ledger/session/useLedger.ts'
import { formatBRL } from '@financas/app-data/lib/format.ts'
import {
  DESCRIPTION_MAX_LENGTH,
  guessCategory,
  knownPlace,
  toLocalDate,
  usualEntries,
  type UsualEntry,
} from '@financas/core'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { BackHandler, Keyboard, ScrollView, StyleSheet, TextInput, View } from 'react-native'
import Animated, { FadeIn, FadeInRight } from 'react-native-reanimated'

import { color, motion, space, type } from '../../theme/tokens.ts'
import { Button } from '../../ui/blocks.tsx'
import { CalendarPicker } from '../../ui/CalendarPicker.tsx'
import { Chip, ChipRow } from '../../ui/Chip.tsx'
import { haptic } from '../../ui/haptics.ts'
import { ArrowLeftRight, Calendar, ChevronLeft, CreditCard, Tag } from '../../ui/icons.ts'
import { AmountDisplay, Keypad } from '../../ui/Keypad.tsx'
import { Press } from '../../ui/Press.tsx'
import { Segmented } from '../../ui/Segmented.tsx'
import { useSheet, useUnsaved } from '../../ui/Sheet.tsx'
import { useToast } from '../../ui/Toast.tsx'
import { Txt } from '../../ui/Txt.tsx'
import { ACCOUNT_LOOKS } from '../accounts/looks.ts'
import { lookOf } from '../ledger/categoryLook.ts'
import { relativeDay } from '../ledger/days.ts'
import {
  AccountPicker,
  CategoryPicker,
  installmentHint,
  InstallmentsPicker,
  TagsPicker,
} from './pickers.tsx'
import { useEntryHistory } from './useEntryHistory.ts'

const KINDS: readonly { value: EntryKind; label: string }[] = [
  { value: 'expense', label: 'Gasto' },
  { value: 'income', label: 'Receita' },
  { value: 'transfer', label: 'Transferência' },
]

type Page = 'form' | 'category' | 'account' | 'toAccount' | 'date' | 'installments' | 'tags'

const PAGE_TITLES: Record<Exclude<Page, 'form'>, string> = {
  category: 'Categoria',
  account: 'Conta',
  toAccount: 'Para onde vai',
  date: 'Data',
  installments: 'Parcelas',
  tags: 'Tags',
}

export function EntryForm({
  editing,
  start,
  onSaved,
}: {
  editing?: Transaction
  /** Valores de partida (repetir, pagar, vir do Financin). */
  start?: Partial<EntryDraft>
  onSaved?: (id: string | null) => void
}) {
  const gateway = useLedgerGateway()
  const { accounts, categories } = useLedgerData()
  const history = useEntryHistory()
  const toast = useToast()
  const { close } = useSheet()
  const today = toLocalDate(new Date())
  /** Uma por formulário aberto: tocar duas vezes nunca grava dois (ADR 0043). */
  const [key] = useState(() => crypto.randomUUID())
  const active = accounts.filter((a) => a.archivedAt === null || a.id === editing?.accountId)
  const [draft, setDraft] = useState<EntryDraft>(() => ({
    kind: 'expense',
    cents: 0,
    description: '',
    occurredOn: today,
    accountId: '',
    toAccountId: null,
    categoryId: null,
    installments: 1,
    tagIds: [],
    ...start,
  }))
  const [chosenCategory, setChosenCategory] = useState((start?.categoryId ?? null) !== null)
  /** Escolhida à mão (ou veio decidida): nenhum preenchimento automático troca. */
  const [handCategory, setHandCategory] = useState(chosenCategory)
  const [handAccount, setHandAccount] = useState((start?.accountId ?? '') !== '')
  const [page, setPage] = useState<Page>('form')
  useUnsaved(draft)
  const [typing, setTyping] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const sending = useRef(false)

  // Conta: a escolhida; senão, a de sempre neste lugar; a do último lançamento; a primeira.
  const usual = useMemo(
    () =>
      draft.kind === 'transfer' ? null : knownPlace(draft.description, draft.kind, history.rows),
    [draft.description, draft.kind, history.rows],
  )
  // Parcelas pedem cartão: "300 em 3x" num lugar do débito não pode virar à vista calado.
  const cards = active.filter((a) => a.card !== null)
  const pool =
    draft.kind === 'expense' && draft.installments > 1 && cards.length > 0 ? cards : active
  const accountId =
    draft.accountId !== ''
      ? draft.accountId
      : (pool.find((a) => a.id === usual?.accountId)?.id ??
        lastAccount(
          history.rows,
          pool.map((a) => a.id),
        ) ??
        pool[0]?.id ??
        '')
  const account = accounts.find((a) => a.id === accountId) ?? null
  const guessed = useMemo(
    () =>
      draft.kind === 'transfer'
        ? null
        : guessCategory(draft.description, draft.kind, { ...history, categories }),
    [draft.description, draft.kind, history, categories],
  )
  const categoryId = draft.kind === 'transfer' ? null : chosenCategory ? draft.categoryId : guessed
  const category = categories.find((c) => c.id === categoryId) ?? null
  const canSplit =
    editing === undefined && draft.kind === 'expense' && account !== null && account.card !== null
  const ready: EntryDraft = {
    ...draft,
    accountId,
    categoryId,
    installments: canSplit ? draft.installments : 1,
  }

  const change = (part: Partial<EntryDraft>) => {
    setProblem(null)
    setDraft((old) => ({ ...old, ...part }))
  }

  const suggestions = useMemo(() => {
    if (editing !== undefined || draft.kind === 'transfer') return []
    const typed = draft.description.trim()
    const found = usualEntries(
      history.rows,
      new Date(),
      typed === '' ? 6 : 8,
      typed === '' ? {} : { startsWith: typed, minTimes: 1, lookbackDays: 365 },
    )
    return found.filter(
      (u) => u.amountCents < 0 === (draft.kind === 'expense') && u.description !== typed,
    )
  }, [history.rows, draft.description, draft.kind, editing])

  const applyUsual = (u: UsualEntry) => {
    haptic.tick()
    if (!handCategory) setChosenCategory(u.categoryId !== null)
    change({
      description: u.description,
      ...(!handCategory && { categoryId: u.categoryId }),
      ...(!handAccount && pool.some((a) => a.id === u.accountId) && { accountId: u.accountId }),
      // O valor digitado manda; vazio, vem o de sempre.
      ...(draft.cents === 0 && { cents: Math.abs(u.amountCents) }),
    })
    Keyboard.dismiss()
  }

  const submit = async () => {
    if (sending.current) return
    const issue = draftIssue(ready, accounts)
    if (issue !== null) {
      haptic.reject()
      setProblem(issue.message)
      return
    }
    sending.current = true
    setSaving(true)
    const description = draftDescription(ready, category?.name ?? null)
    const finish = (error: keyof typeof LEDGER_ERROR_MESSAGES | null) => {
      sending.current = false
      setSaving(false)
      if (error === null) return true
      haptic.reject()
      setProblem(LEDGER_ERROR_MESSAGES[error])
      return false
    }
    if (editing !== undefined) {
      const saved = await saveEditedEntry(gateway, editing, ready, description)
      if (!finish(saved.ok ? null : saved.error)) return
      haptic.done()
      close()
      toast({ text: 'Alteração salva.' })
      return
    }
    const saved = await saveNewEntry(gateway, { draft: ready, description, key, accounts })
    if (!finish(saved.ok ? null : saved.error) || !saved.ok) return
    haptic.done()
    onSaved?.(saved.value.id)
    close()
    const kind =
      ready.kind === 'transfer'
        ? 'transfer'
        : ready.installments > 1
          ? 'installments'
          : 'transaction'
    toast({
      text: saved.value.withoutTags
        ? `${description} lançado, mas sem as tags.`
        : doneText(ready, description),
      undo: () => {
        void gateway.cancelCreate(kind, key).then((undone) => {
          if (!undone.ok) toast({ tone: 'problem', text: LEDGER_ERROR_MESSAGES[undone.error] })
        })
      },
    })
  }

  if (active.length === 0) {
    return (
      <View style={styles.empty}>
        <Txt align="center">
          Antes de lançar, cadastre uma conta em Contas: é dela que o dinheiro entra ou sai.
        </Txt>
      </View>
    )
  }

  const back = () => {
    setPage('form')
  }
  if (page !== 'form') {
    return (
      <SubPage title={PAGE_TITLES[page]} onBack={back}>
        {page === 'category' && draft.kind !== 'transfer' && (
          <CategoryPicker
            kind={draft.kind}
            value={categoryId}
            onChange={(next) => {
              setChosenCategory(true)
              setHandCategory(true)
              change({ categoryId: next?.id ?? null })
              // Mãe com subcategorias fica aberta para escolher a filha.
              if (next === null || !categories.some((c) => c.parentId === next.id)) back()
            }}
          />
        )}
        {(page === 'account' || page === 'toAccount') && (
          <AccountPicker
            value={page === 'account' ? accountId : draft.toAccountId}
            accounts={page === 'account' ? active : active.filter((a) => a.id !== accountId)}
            onChange={(id) => {
              if (page === 'account') setHandAccount(true)
              change(page === 'account' ? { accountId: id } : { toAccountId: id })
              back()
            }}
          />
        )}
        {page === 'date' && (
          <CalendarPicker
            value={draft.occurredOn}
            today={today}
            onChange={(date) => {
              change({ occurredOn: date })
              back()
            }}
          />
        )}
        {page === 'installments' && account?.card != null && (
          <InstallmentsPicker
            value={draft.installments}
            cents={draft.cents}
            purchasedOn={draft.occurredOn}
            card={account.card}
            onChange={(count) => {
              // As parcelas são deste cartão: trocar o nome do lugar não muda mais a conta.
              setHandAccount(true)
              change({ installments: count, accountId })
            }}
          />
        )}
        {page === 'tags' && (
          <TagsPicker
            value={draft.tagIds}
            onChange={(ids) => {
              change({ tagIds: ids })
            }}
          />
        )}
      </SubPage>
    )
  }

  const look = lookOf(category)
  const accountLook = account === null ? null : ACCOUNT_LOOKS[account.kind]
  const target = accounts.find((a) => a.id === draft.toAccountId) ?? null
  return (
    <Animated.View entering={FadeIn.duration(motion.quick)} style={styles.form}>
      <View style={styles.gutter}>
        <Segmented
          label="Tipo do lançamento"
          options={editing === undefined ? KINDS : KINDS.slice(0, 2)}
          value={draft.kind}
          onChange={(kind) => {
            // Categoria de gasto não serve para receita, e vice-versa.
            setChosenCategory(false)
            setHandCategory(false)
            change({ kind, categoryId: null, installments: 1 })
          }}
        />
        <Press
          scaleTo={1}
          reveal
          accessibilityLabel={`Valor: ${formatBRL(draft.cents)}. Toque para mudar.`}
          onPress={() => {
            Keyboard.dismiss()
          }}
        >
          <AmountDisplay cents={draft.cents} tone={draft.kind === 'income' ? 'income' : 'ink'} />
        </Press>
        <TextInput
          value={draft.description}
          onChangeText={(description) => {
            change({ description })
          }}
          placeholder={
            draft.kind === 'expense'
              ? 'Onde ou com quê?'
              : draft.kind === 'income'
                ? 'De onde veio?'
                : 'Motivo (opcional)'
          }
          accessibilityLabel="Descrição"
          placeholderTextColor={color.sub}
          selectionColor={color.link}
          cursorColor={color.link}
          maxLength={DESCRIPTION_MAX_LENGTH}
          maxFontSizeMultiplier={1.35}
          returnKeyType="done"
          submitBehavior="blurAndSubmit"
          onFocus={() => {
            setTyping(true)
          }}
          onBlur={() => {
            setTyping(false)
          }}
          style={styles.input}
        />
      </View>

      <ChipRow>
        <Chip
          title={
            draft.occurredOn === today ? 'Hoje' : capital(relativeDay(draft.occurredOn, today))
          }
          icon={Calendar}
          label={`Data: ${relativeDay(draft.occurredOn, today)}`}
          onPress={() => {
            setPage('date')
          }}
        />
        <Chip
          title={account?.name ?? 'Escolha a conta'}
          icon={accountLook?.icon ?? CreditCard}
          {...(accountLook !== null && { tint: accountLook.tint })}
          label={`${draft.kind === 'income' ? 'Entra em' : 'Sai de'}: ${account?.name ?? 'escolha a conta'}`}
          onPress={() => {
            setPage('account')
          }}
        />
        {draft.kind === 'transfer' ? (
          <Chip
            title={target === null ? 'Para onde?' : `Para ${target.name}`}
            icon={ArrowLeftRight}
            onPress={() => {
              setPage('toAccount')
            }}
          />
        ) : (
          <Chip
            title={category === null ? 'Categoria' : categoryLabel(category, categories)}
            icon={look.icon}
            tint={look.tint}
            label={`Categoria: ${category?.name ?? 'nenhuma'}`}
            onPress={() => {
              setPage('category')
            }}
          />
        )}
        {canSplit && (
          <Chip
            title={draft.installments === 1 ? 'À vista' : `${String(draft.installments)}×`}
            icon={CreditCard}
            onPress={() => {
              setPage('installments')
            }}
          />
        )}
        {draft.kind !== 'transfer' && (
          <Chip
            title={draft.tagIds.length === 0 ? 'Tags' : `Tags: ${String(draft.tagIds.length)}`}
            icon={Tag}
            onPress={() => {
              setPage('tags')
            }}
          />
        )}
      </ChipRow>

      {suggestions.length > 0 && (
        <View style={styles.usual}>
          <Txt as="footnote" tone="sub" style={styles.gutter}>
            {draft.description.trim() === '' ? 'De sempre' : 'Você já lançou'}
          </Txt>
          <ChipRow>
            {suggestions.map((u) => (
              <Chip
                key={u.key}
                title={`${u.description} · ${formatBRL(Math.abs(u.amountCents))}`}
                onPress={() => {
                  applyUsual(u)
                }}
              />
            ))}
          </ChipRow>
        </View>
      )}

      {!typing && (
        <View style={styles.keypad}>
          <Keypad
            cents={draft.cents}
            onChange={(cents) => {
              change({ cents })
            }}
          />
        </View>
      )}

      <View style={styles.footer}>
        {problem !== null ? (
          <Txt as="footnote" tone="expenseText" align="center" accessibilityLiveRegion="assertive">
            {problem}
          </Txt>
        ) : (
          canSplit &&
          draft.installments > 1 &&
          account.card !== null && (
            <Txt as="footnote" tone="sub" align="center">
              {installmentHint(draft.installments, draft.cents, draft.occurredOn, account.card)}
            </Txt>
          )
        )}
        <Button
          title={saving ? 'Salvando…' : editing === undefined ? 'Lançar' : 'Salvar'}
          disabled={saving}
          onPress={() => void submit()}
        />
      </View>
    </Animated.View>
  )
}

/** Página dentro da folha: volta pela seta ou pelo gesto do Android. */
export function SubPage({
  title,
  onBack,
  children,
}: {
  title: string
  onBack: () => void
  children: ReactNode
}) {
  useEffect(() => {
    Keyboard.dismiss()
    const listener = BackHandler.addEventListener('hardwareBackPress', () => {
      onBack()
      return true
    })
    return () => {
      listener.remove()
    }
  }, [onBack])
  return (
    <Animated.View
      entering={FadeInRight.springify().damping(28).stiffness(260)}
      style={styles.subPage}
    >
      <Press style={styles.back} onPress={onBack} accessibilityLabel={`Voltar de ${title}`}>
        <ChevronLeft size={22} color={color.link} />
        <Txt as="bodyMedium" tone="link">
          {title}
        </Txt>
      </Press>
      <ScrollView
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.subBody}
      >
        {children}
      </ScrollView>
    </Animated.View>
  )
}

function doneText(draft: EntryDraft, description: string): string {
  const value = formatBRL(draft.cents)
  if (draft.kind === 'transfer') return `${value} transferidos.`
  if (draft.installments > 1) {
    return `${description} lançado em ${String(draft.installments)}×, no total de ${value}.`
  }
  return `${description}, ${value}. Lançado.`
}

const capital = (text: string) => text.charAt(0).toLocaleUpperCase('pt-BR') + text.slice(1)

const styles = StyleSheet.create({
  form: { gap: 12, flexShrink: 1 },
  gutter: { paddingHorizontal: space.gutter },
  input: {
    ...type.body,
    lineHeight: undefined,
    minHeight: space.touch,
    textAlign: 'center',
    color: color.ink,
    paddingVertical: 6,
  },
  usual: { gap: 6 },
  keypad: { paddingHorizontal: space.gutter },
  footer: { gap: 10, paddingHorizontal: space.gutter },
  empty: { paddingHorizontal: 24, paddingVertical: 24 },
  subPage: { flexShrink: 1, gap: 8 },
  back: {
    minHeight: space.touch,
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 2,
    paddingHorizontal: 10,
  },
  subBody: { paddingBottom: 12, paddingHorizontal: space.gutter },
})
