/**
 * Conferir o saldo com o banco: a pessoa digita o que o banco mostra, o app diz a diferença
 * e, se ela quiser, acerta o saldo de antes do app (ADR 0055). Um lançamento de ajuste sujaria
 * gasto, média e previsão; o saldo inicial não entra em nenhuma dessas contas.
 */
import type { Account } from '@financas/app-data/ledger/domain/types.ts'
import {
  useBalances,
  useLedgerData,
  useLedgerGateway,
} from '@financas/app-data/ledger/session/useLedger.ts'
import { formatBRL } from '@financas/app-data/lib/format.ts'
import { sumCents, toLocalDate, type Cents, type LocalDate } from '@financas/core'
import { useRouter } from 'expo-router'
import { useState, useSyncExternalStore } from 'react'
import { StyleSheet, View } from 'react-native'

import { prefs } from '../../lib/deviceStorage.ts'
import { chart } from '../../theme/tokens.ts'
import { Button, Card, Group, Row, Tile } from '../../ui/blocks.tsx'
import { CircleCheck } from '../../ui/icons.ts'
import { MoneyField } from '../../ui/MoneyField.tsx'
import { useSheet } from '../../ui/Sheet.tsx'
import { SwitchRow } from '../../ui/SwitchRow.tsx'
import { useToast } from '../../ui/Toast.tsx'
import { Txt } from '../../ui/Txt.tsx'
import { useAction } from '../../ui/useAction.ts'
import { relativeDay } from '../ledger/days.ts'

/** Só a data, por conta e neste aparelho: o banco de dados ainda não guarda isto. */
const NAME = 'saldo-conferido'

function read(): Record<string, LocalDate> {
  try {
    const saved: unknown = JSON.parse(prefs.get(NAME) ?? '{}')
    return typeof saved === 'object' && saved !== null ? (saved as Record<string, LocalDate>) : {}
  } catch {
    return {}
  }
}

let checked = read()
const listeners = new Set<() => void>()

/** `undefined` = volta a "ainda não conferido". */
function markChecked(accountId: string, on: LocalDate | undefined): void {
  const next = new Map(Object.entries(checked))
  if (on === undefined) next.delete(accountId)
  else next.set(accountId, on)
  checked = Object.fromEntries(next)
  prefs.set(NAME, JSON.stringify(checked))
  for (const listener of listeners) listener()
}

const useChecked = () =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    () => checked,
  )

const checkedText = (on: LocalDate | undefined, today: LocalDate) =>
  on === undefined ? 'Ainda não conferido' : `Conferido ${onText(on, today)}`
const onText = (on: LocalDate, today: LocalDate) => {
  const day = relativeDay(on, today)
  return /^\d/.test(day) ? `em ${day}` : day
}

export function BalanceCheckRow({
  accounts,
  balances,
}: {
  accounts: readonly Account[]
  balances: ReadonlyMap<string, Cents>
}) {
  const sheet = useSheet()
  const dates = useChecked()
  const today = toLocalDate(new Date())
  const [only] = accounts
  if (only === undefined) return null
  const one = accounts.length === 1
  const open = (account: Account) => {
    sheet.open({
      title: `Conferir ${account.name}`,
      body: <CheckForm account={account} balanceCents={balances.get(account.id) ?? 0} />,
    })
  }
  const missing = accounts.filter((a) => dates[a.id] === undefined).length
  const oldest = accounts.map((a) => dates[a.id] ?? '').sort()[0]
  return (
    <Row
      leading={<Tile icon={CircleCheck} tint={chart[1]} />}
      title="Conferir saldo com o banco"
      detail={
        one || missing === accounts.length
          ? checkedText(dates[only.id], today)
          : missing > 0
            ? `${String(missing)} de ${String(accounts.length)} contas ainda não conferidas`
            : `A mais antiga, ${checkedText(oldest, today).toLowerCase()}`
      }
      chevron
      onPress={() => {
        if (one) {
          open(only)
          return
        }
        sheet.open({
          title: 'Conferir saldo com o banco',
          body: (
            <Group onGlass>
              {accounts.map((a) => (
                <Row
                  key={a.id}
                  title={a.name}
                  detail={checkedText(dates[a.id], today)}
                  trailing={
                    <Txt as="bodyMedium" tabular>
                      {formatBRL(balances.get(a.id) ?? 0)}
                    </Txt>
                  }
                  chevron
                  onPress={() => {
                    open(a)
                  }}
                />
              ))}
            </Group>
          ),
        })
      }}
    />
  )
}

function CheckForm({
  account: opened,
  balanceCents: shown,
}: {
  account: Account
  balanceCents: Cents
}) {
  const sheet = useSheet()
  const router = useRouter()
  const toast = useToast()
  const gateway = useLedgerGateway()
  const { accounts, reload } = useLedgerData()
  const now = useBalances()
  // A folha pode ficar aberta enquanto a pessoa olha o banco, e chegar lançamento de outro
  // aparelho: a conta usa sempre o saldo de agora (falha AA1).
  const account = accounts.find((a) => a.id === opened.id) ?? opened
  const balanceCents = now.status === 'ready' ? (now.byAccount.get(account.id) ?? 0) : shown
  const { run, saving } = useAction()
  const today = toLocalDate(new Date())
  const [cents, setCents] = useState(0)
  const [typed, setTyped] = useState(false)
  const [negative, setNegative] = useState(false)
  const [asked, setAsked] = useState(false)
  const real = negative ? -cents : cents
  const diff = sumCents([real, -balanceCents])

  /** Grava valores prontos, e não "some a diferença": repetir depois de uma falha dá no mesmo. */
  const save = (openingBalanceCents: Cents) =>
    gateway.updateAccount(account.id, {
      name: account.name,
      kind: account.kind,
      card: account.card,
      openingBalanceCents,
    })
  const adjust = async () => {
    const before = { checkedOn: checked[account.id], opening: account.openingBalanceCents }
    const saved = await run(
      () => save(sumCents([before.opening, diff])),
      'Saldo acertado. Agora é o do banco.',
      async () => {
        const undone = await save(before.opening)
        if (undone.ok) {
          markChecked(account.id, before.checkedOn)
          reload()
        }
        return undone
      },
    )
    if (!saved) return
    markChecked(account.id, today)
    reload()
    sheet.close()
  }

  return (
    <View style={styles.form}>
      <Txt tone="sub">
        No Fin4n, {account.name} tem {formatBRL(balanceCents)} hoje. Quanto aparece no banco agora?
      </Txt>
      <MoneyField
        label="Saldo no banco"
        cents={cents}
        zero={typed}
        onChange={(next) => {
          setAsked(false)
          // Apagar o que estava escrito não é dizer que o banco tem zero.
          setTyped(next > 0 || cents === 0)
          setCents(next)
        }}
      />
      <SwitchRow
        title="Está negativo"
        value={negative}
        onChange={(next) => {
          setAsked(false)
          setNegative(next)
        }}
      />
      {!asked || diff === 0 ? (
        <Button
          title="Conferir"
          disabled={!typed}
          onPress={() => {
            if (diff !== 0) {
              setAsked(true)
              return
            }
            markChecked(account.id, today)
            toast({ text: 'O saldo bateu com o banco.' })
            sheet.close()
          }}
        />
      ) : (
        <>
          <Card>
            <Txt as="headline" accessibilityLiveRegion="polite">
              {diff < 0
                ? `O banco tem ${formatBRL(-diff)} a menos`
                : `O banco tem ${formatBRL(diff)} a mais`}
            </Txt>
            <Txt as="subhead" tone="sub">
              {diff < 0
                ? 'Deve faltar lançar um gasto, ou um valor entrou duas vezes.'
                : 'Deve faltar lançar uma entrada, ou um gasto entrou duas vezes.'}
            </Txt>
          </Card>
          <Button
            title="Procurar nos lançamentos"
            kind="quiet"
            onPress={() => {
              sheet.close()
              router.push(`/conta/${account.id}`)
            }}
          />
          <Button
            title={`Acertar para ${formatBRL(real)}`}
            disabled={saving}
            onPress={() => void adjust()}
          />
          <Txt as="footnote" tone="sub">
            O acerto muda o saldo que a conta tinha antes do app. Não conta como gasto nem entrada,
            e os saldos dos dias passados mudam junto. Se depois você lançar ou importar o que
            faltava, confira de novo.
          </Txt>
        </>
      )}
    </View>
  )
}

const styles = StyleSheet.create({ form: { gap: 16 } })
