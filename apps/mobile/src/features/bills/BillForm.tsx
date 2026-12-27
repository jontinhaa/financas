/** Cadastrar ou mudar uma conta. O resto da tela lembra do dia por ela. */
import { useLedgerData } from '@financas/app-data/ledger/session/useLedger.ts'
import { formatBRL } from '@financas/app-data/lib/format.ts'
import type { SeriesItem } from '@financas/app-data/recurring/session/recurringData.ts'
import {
  BILL_NAME_MAX_LENGTH,
  toLocalDate,
  type Bill,
  type BillCadence,
  type LocalDate,
} from '@financas/core'
import { useState } from 'react'
import { StyleSheet, View } from 'react-native'

import { color } from '../../theme/tokens.ts'
import { Button, Group, LinkButton, Row, Tile } from '../../ui/blocks.tsx'
import { CalendarPicker } from '../../ui/CalendarPicker.tsx'
import { Chip } from '../../ui/Chip.tsx'
import { Field } from '../../ui/Field.tsx'
import { Calendar, Landmark } from '../../ui/icons.ts'
import { MoneyField } from '../../ui/MoneyField.tsx'
import { Segmented } from '../../ui/Segmented.tsx'
import { useSheet, useUnsaved } from '../../ui/Sheet.tsx'
import { SwitchRow } from '../../ui/SwitchRow.tsx'
import { Txt } from '../../ui/Txt.tsx'
import { SubPage } from '../entry/EntryForm.tsx'
import { AccountPicker, CategoryPicker } from '../entry/pickers.tsx'
import { lookOf } from '../ledger/categoryLook.ts'
import { dayLabel } from '../ledger/days.ts'
import { repeatText } from './billText.ts'
import { useBillActions } from './useBillActions.ts'

const CADENCES: readonly { value: BillCadence; label: string }[] = [
  { value: 'monthly', label: 'Todo mês' },
  { value: 'yearly', label: 'Todo ano' },
  { value: 'once', label: 'Uma vez' },
]
type Page = 'form' | 'date' | 'end' | 'category' | 'account'
const TITLES: Record<Exclude<Page, 'form'>, string> = {
  date: 'Vencimento',
  end: 'Último vencimento',
  category: 'Categoria',
  account: 'Conta',
}

/** Começa de uma cobrança que o app achou: só falta conferir. */
export function billFromSeries(item: SeriesItem): Omit<Bill, 'id'> {
  const { series } = item
  return {
    name: item.label.slice(0, BILL_NAME_MAX_LENGTH),
    amountCents: series.variable ? series.typicalCents : series.last.amountCents,
    varies: series.variable,
    cadence: series.cadence,
    firstDueOn: series.nextOn,
    endsOn: null,
    categoryId: null,
    accountId: series.last.accountId,
    seriesKey: item.hash,
  }
}

/** Valores parecidos: "é esta cobrança que já aparece?" */
const NEAR = 0.25

export function BillForm({
  start,
  editing,
  found = [],
  onSaved,
}: {
  start?: Omit<Bill, 'id'>
  editing?: Bill
  /** O que o app achou e ainda não tem conta. */
  found?: readonly SeriesItem[]
  onSaved?: () => void
}) {
  const { close } = useSheet()
  const { accounts, categories } = useLedgerData()
  const { saving, save } = useBillActions()
  const today = toLocalDate(new Date())
  /** Um por folha aberta: tocar duas vezes não cadastra duas. */
  const [id] = useState(() => editing?.id ?? crypto.randomUUID())
  const [page, setPage] = useState<Page>('form')
  const [bill, setBill] = useState<Omit<Bill, 'id'>>(
    () =>
      editing ??
      start ?? {
        name: '',
        amountCents: 0,
        varies: false,
        cadence: 'monthly',
        firstDueOn: today,
        endsOn: null,
        categoryId: null,
        accountId: null,
        seriesKey: null,
      },
  )
  const [problem, setProblem] = useState<{ field: 'name' | 'amount'; text: string } | null>(null)
  useUnsaved(bill)
  const change = (part: Partial<Omit<Bill, 'id'>>) => {
    setProblem(null)
    setBill((old) => ({ ...old, ...part }))
  }
  const back = () => {
    setPage('form')
  }

  if (page !== 'form') {
    return (
      <SubPage title={TITLES[page]} onBack={back}>
        {page === 'date' && (
          <CalendarPicker
            value={bill.firstDueOn}
            today={today}
            onChange={(firstDueOn: LocalDate) => {
              change({
                firstDueOn,
                ...(bill.endsOn !== null && bill.endsOn < firstDueOn && { endsOn: null }),
              })
              back()
            }}
          />
        )}
        {page === 'end' && (
          <View style={styles.block}>
            <CalendarPicker
              value={bill.endsOn}
              today={today}
              min={bill.firstDueOn}
              onChange={(endsOn: LocalDate) => {
                if (endsOn < bill.firstDueOn) return
                change({ endsOn })
                back()
              }}
            />
            <LinkButton
              title="Sem fim"
              onPress={() => {
                change({ endsOn: null })
                back()
              }}
            />
          </View>
        )}
        {page === 'category' && (
          <CategoryPicker
            kind="expense"
            value={bill.categoryId}
            onChange={(category) => {
              change({ categoryId: category?.id ?? null })
              back()
            }}
          />
        )}
        {page === 'account' && (
          <AccountPicker
            value={bill.accountId}
            accounts={accounts.filter((a) => a.archivedAt === null)}
            onChange={(accountId) => {
              change({ accountId })
              back()
            }}
          />
        )}
      </SubPage>
    )
  }

  const category = categories.find((c) => c.id === bill.categoryId) ?? null
  const look = lookOf(category)
  const account = accounts.find((a) => a.id === bill.accountId)
  const alike =
    bill.seriesKey !== null && start === undefined
      ? []
      : found.filter(
          (f) =>
            f.series.cadence === bill.cadence &&
            bill.amountCents > 0 &&
            Math.abs(f.series.typicalCents - bill.amountCents) <= bill.amountCents * NEAR,
        )
  const submit = async () => {
    const name = bill.name.trim()
    if (name === '') {
      setProblem({ field: 'name', text: 'Dê um nome para a conta.' })
      return
    }
    if (bill.amountCents === 0) {
      setProblem({ field: 'amount', text: 'Diga quanto costuma ser.' })
      return
    }
    if (await save({ ...bill, name, id }, editing === undefined)) {
      onSaved?.()
      close()
    }
  }
  return (
    <View style={styles.form}>
      <Field
        label="Nome"
        value={bill.name}
        maxLength={BILL_NAME_MAX_LENGTH}
        placeholder="Luz, aluguel, escola…"
        onChangeText={(name) => {
          change({ name })
        }}
        {...(problem?.field === 'name' && { error: problem.text })}
      />
      <MoneyField
        label={bill.varies ? 'Quanto costuma ser' : 'Valor'}
        cents={bill.amountCents}
        onChange={(amountCents) => {
          change({ amountCents })
        }}
        {...(problem?.field === 'amount' && { error: problem.text })}
      />
      <SwitchRow
        title="O valor muda"
        detail="Como luz e água: eu estimo pelos últimos pagamentos"
        value={bill.varies}
        onChange={(varies) => {
          change({ varies })
        }}
      />
      <Segmented
        label="Repetição"
        options={CADENCES}
        value={bill.cadence}
        onChange={(cadence) => {
          change({ cadence, ...(cadence === 'once' && { endsOn: null }) })
        }}
      />
      <Group onGlass>
        <Row
          leading={<Tile icon={Calendar} tint={color.sub} />}
          title="Vencimento"
          detail={`${dayLabel(bill.firstDueOn, today)}. ${repeatText(bill)}`}
          detailLines={2}
          chevron
          onPress={() => {
            setPage('date')
          }}
        />
        {bill.cadence !== 'once' && (
          <Row
            leading={<Tile icon={Calendar} tint={color.sub} />}
            title="Último vencimento"
            detail={bill.endsOn === null ? 'Sem fim' : dayLabel(bill.endsOn, today)}
            chevron
            onPress={() => {
              setPage('end')
            }}
          />
        )}
        <Row
          leading={<Tile icon={look.icon} tint={look.tint} />}
          title="Categoria"
          detail={category?.name ?? 'Sem categoria'}
          chevron
          onPress={() => {
            setPage('category')
          }}
        />
        <Row
          leading={<Tile icon={Landmark} tint={color.sub} />}
          title="Sai de"
          detail={account?.name ?? 'Decido na hora'}
          chevron
          onPress={() => {
            setPage('account')
          }}
        />
      </Group>
      {alike.length > 0 && (
        <View style={styles.block}>
          <Txt as="subheadMedium" tone="sub">
            É uma destas que já aparecem? Assim eu marco como paga sozinho.
          </Txt>
          <View style={styles.wrap}>
            {alike.slice(0, 4).map((f) => (
              <Chip
                key={f.hash}
                title={`${f.label}, ${formatBRL(f.series.typicalCents)}`}
                selected={bill.seriesKey === f.hash}
                onPress={() => {
                  change({ seriesKey: bill.seriesKey === f.hash ? null : f.hash })
                }}
              />
            ))}
          </View>
        </View>
      )}
      <Button
        title={saving ? 'Salvando…' : editing === undefined ? 'Guardar conta' : 'Salvar'}
        disabled={saving}
        onPress={() => void submit()}
      />
    </View>
  )
}

const styles = StyleSheet.create({
  form: { gap: 16 },
  block: { gap: 8 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
})
