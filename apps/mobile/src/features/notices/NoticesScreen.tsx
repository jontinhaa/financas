/** Compras avisadas pelo banco: lançar ou ignorar, e a escolha de quem pode ser lido. */
import { useAuth } from '@financas/app-data/auth/session/useAuth.ts'
import { useLedgerData, useLedgerGateway } from '@financas/app-data/ledger/session/useLedger.ts'
import { useLoad } from '@financas/app-data/lib/useLoad.ts'
import { draftDescription, saveNewEntry } from '@financas/app-data/entry/entryDraft.ts'
import { categoryLabel } from '@financas/app-data/ledger/domain/categoryTree.ts'
import {
  LEDGER_ERROR_MESSAGES,
  ok,
  type LedgerErrorCode,
} from '@financas/app-data/ledger/domain/errors.ts'
import { formatBRL } from '@financas/app-data/lib/format.ts'
import { addDays, toLocalDate, twinNotices, waitingNotices } from '@financas/core'
import { useCallback, useEffect, useRef, useState } from 'react'
import { AppState, StyleSheet, View } from 'react-native'
import Animated, { FadeOut, LinearTransition } from 'react-native-reanimated'

import { phone } from '../../lib/phone.ts'
import { chart, color, motion, space } from '../../theme/tokens.ts'
import { Button, Card, Empty, Group, Section, Tile } from '../../ui/blocks.tsx'
import { Chip } from '../../ui/Chip.tsx'
import { haptic } from '../../ui/haptics.ts'
import { Inbox, Landmark, ShieldCheck } from '../../ui/icons.ts'
import { RowMoney } from '../../ui/Money.tsx'
import { PushScreen } from '../../ui/PushScreen.tsx'
import { useSheet } from '../../ui/Sheet.tsx'
import { SwitchRow } from '../../ui/SwitchRow.tsx'
import { useToast } from '../../ui/Toast.tsx'
import { Txt } from '../../ui/Txt.tsx'
import { ACCOUNT_LOOKS } from '../accounts/looks.ts'
import { AccountPicker, CategoryPicker } from '../entry/pickers.tsx'
import { useEntryHistory } from '../entry/useEntryHistory.ts'
import { useOpenEntry } from '../entry/useOpenEntry.tsx'
import { lookOf } from '../ledger/categoryLook.ts'
import { relativeDay } from '../ledger/days.ts'
import { useSessionMode } from '../session/SessionRoot.tsx'
import { BANK_APPS, isWallet } from './banks.ts'
import {
  backToInbox,
  collectNotices,
  dropFromInbox,
  finishInInbox,
  NOTICE_DAYS,
  setApart,
  useInbox,
  type InboxItem,
} from './inbox.ts'
import { niceName } from './niceName.ts'
import { noticeEntry, noticeKind, type NoticeChoice, type NoticeEntry } from './noticeEntry.ts'

interface Waiting {
  /** O que falta lançar: o que já está nos lançamentos sai sozinho da lista. */
  items: readonly InboxItem[]
  /** Aviso a perguntar → o outro da mesma compra, e se esse já foi lançado. */
  twins: ReadonlyMap<string, { other: InboxItem; launched: boolean }>
}

const NOTHING: Waiting = { items: [], twins: new Map() }

export const useWaitingNotices = (): readonly InboxItem[] => useWaiting().items

function useWaiting(): Waiting {
  const inbox = useInbox()
  const gateway = useLedgerGateway()
  const today = toLocalDate(new Date())
  const any = inbox.length > 0
  const load = useCallback(
    () =>
      any
        ? gateway.listTransactionsBetween(addDays(today, -NOTICE_DAYS - 2), addDays(today, 3))
        : Promise.resolve(ok([])),
    [any, gateway, today],
  )
  const { result } = useLoad(`compras-do-banco:${String(any)}:${today}`, load)
  // Sem conferir o que já existe, melhor não oferecer nada do que lançar em dobro.
  if (result?.ok !== true) return NOTHING
  const items = waitingNotices(
    inbox.filter((item) => item.done !== true),
    result.value,
    inbox.filter((item) => item.done === true),
  )
  // Procura o par em tudo o que chegou: se um já foi lançado, o outro ainda precisa de resposta.
  // Pix não passa pela carteira.
  const pairs = twinNotices(
    inbox
      .filter((item) => item.pix !== true)
      .map((item) => ({ ...item, wallet: isWallet(item.app) })),
  )
  const twins = new Map<string, { other: InboxItem; launched: boolean }>()
  for (const item of items) {
    const other = inbox.find((i) => i.id === pairs.get(item.id))
    if (other === undefined) continue
    const launched = !items.includes(other)
    // Com os dois esperando, quem pergunta é a carteira: o aviso do banco diz mais.
    if (launched || isWallet(item.app)) twins.set(item.id, { other, launched })
  }
  return { items, twins }
}

export function NoticesScreen() {
  const { isDemo } = useSessionMode()
  const waiting = useWaitingNotices()
  return (
    <PushScreen title="Compras do banco">
      {waiting.length === 0 ? (
        <View style={styles.gutter}>
          <Empty
            icon={Inbox}
            title="Nada para lançar"
            text="Quando o banco avisar uma compra, ela aparece aqui e em Conferir."
          />
        </View>
      ) : (
        <NoticeQueue />
      )}
      <Setup isDemo={isDemo} />
    </PushScreen>
  )
}

/** Os avisos que esperam: aqui e na fila de conferir, que junta tudo. */
export function NoticeQueue() {
  const { items: waiting, twins } = useWaiting()
  const today = toLocalDate(new Date())
  const [choices, setChoices] = useState<ReadonlyMap<string, NoticeChoice>>(new Map())
  const { accounts, categories } = useLedgerData()
  const history = useEntryHistory()
  const { launch, busy } = useLaunch()
  const items = waiting.map((item) => ({
    item,
    entry: noticeEntry(item, choices.get(item.id) ?? {}, { ...history, accounts, categories }),
  }))
  const ready = items.filter(({ item, entry }) => entry.ready && !twins.has(item.id))
  if (waiting.length === 0) return null
  return (
    <View style={[styles.gutter, styles.stack]}>
      {ready.length > 1 && (
        <Button
          title={
            ready.length === waiting.length
              ? `Lançar as ${String(ready.length)}`
              : `Lançar as ${String(ready.length)} completas`
          }
          disabled={busy}
          onPress={() => void launch(ready)}
        />
      )}
      {items.map(({ item, entry }) => {
        const twin = twins.get(item.id)
        if (twin !== undefined)
          return <TwinCard key={item.id} item={item} twin={twin} today={today} />
        return (
          <NoticeCard
            key={item.id}
            item={item}
            entry={entry}
            today={today}
            busy={busy}
            onLaunch={() => void launch([{ item, entry }])}
            onChoose={(part) => {
              setChoices((old) => new Map(old).set(item.id, { ...old.get(item.id), ...part }))
            }}
          />
        )
      })}
    </View>
  )
}

interface Launch {
  item: InboxItem
  entry: NoticeEntry
}

/** Lança direto do cartão, uma por vez. A que falhar fica na lista, com o motivo. */
function useLaunch() {
  const gateway = useLedgerGateway()
  const { accounts, categories } = useLedgerData()
  const toast = useToast()
  /** Uma por aviso: tocar de novo depois de uma falha nunca grava dois (ADR 0043). */
  const [keys] = useState(() => new Map<string, string>())
  const [busy, setBusy] = useState(false)
  const lock = useRef(false)
  const launch = async (list: readonly Launch[]) => {
    if (lock.current) return
    lock.current = true
    setBusy(true)
    const saved: { item: InboxItem; key: string; kind: 'installments' | 'transaction' }[] = []
    let problem: LedgerErrorCode | null = null
    for (const { item, entry } of list) {
      const key = keys.get(item.id) ?? crypto.randomUUID()
      keys.set(item.id, key)
      const category = categories.find((c) => c.id === entry.draft.categoryId)
      const result = await saveNewEntry(gateway, {
        draft: entry.draft,
        description: draftDescription(entry.draft, category?.name ?? null),
        key,
        accounts,
      })
      if (!result.ok) {
        problem = result.error
        break
      }
      saved.push({ item, key, kind: entry.draft.installments > 1 ? 'installments' : 'transaction' })
      finishInInbox(item.id)
    }
    lock.current = false
    setBusy(false)
    const undo = () => {
      void Promise.all(
        saved.map(async ({ item, key, kind }) => {
          const undone = await gateway.cancelCreate(kind, key)
          if (!undone.ok) return undone.error
          keys.delete(item.id)
          backToInbox(item)
          return null
        }),
      ).then((errors) => {
        const error = errors.find((e) => e !== null)
        if (error != null) toast({ tone: 'problem', text: LEDGER_ERROR_MESSAGES[error] })
      })
    }
    if (problem !== null) {
      haptic.reject()
      toast({
        tone: 'problem',
        // Parou no meio: as que entraram também se desfazem daqui.
        ...(saved.length > 0 && { undo }),
        text:
          saved.length === 0
            ? LEDGER_ERROR_MESSAGES[problem]
            : `${String(saved.length)} de ${String(list.length)} lançadas. ${LEDGER_ERROR_MESSAGES[problem]}`,
      })
      return
    }
    haptic.done()
    toast({
      text: saved.length === 1 ? 'Lançado.' : `${String(saved.length)} lançados.`,
      undo,
    })
  }
  return { launch, busy }
}

/** O banco e a carteira avisam a mesma compra. Só a pessoa sabe se foram duas. */
function TwinCard({
  item,
  twin: { other, launched },
  today,
}: {
  item: InboxItem
  twin: { other: InboxItem; launched: boolean }
  today: string
}) {
  const toast = useToast()
  const nameOf = (app: string) => BANK_APPS.find((b) => b.id === app)?.name ?? 'outro aplicativo'
  const name = item.who === '' ? 'Sem nome' : niceName(item.who)
  return (
    <Animated.View layout={LinearTransition} exiting={FadeOut.duration(motion.quick)}>
      <Card>
        <View style={styles.head}>
          <View style={styles.flex}>
            <Txt as="headline" numberOfLines={2}>
              {name}
            </Txt>
            <Txt as="footnote" tone="sub">
              {nameOf(item.app)}, {relativeDay(item.on, today)}
            </Txt>
          </View>
          <RowMoney cents={-item.cents} />
        </View>
        <Txt as="subhead" style={styles.ask}>
          {launched
            ? 'Parece a mesma compra que você já lançou.'
            : `Parece a mesma compra do aviso de ${nameOf(other.app)}.`}
        </Txt>
        <View style={styles.buttons}>
          <View style={styles.flex}>
            <Button
              kind="quiet"
              title="São duas"
              label={`São duas compras: ${name}, ${formatBRL(item.cents)}`}
              onPress={() => {
                setApart(item.id)
              }}
            />
          </View>
          <View style={styles.flex}>
            <Button
              title="É a mesma"
              label={`É a mesma compra: ${name}, ${formatBRL(item.cents)}`}
              onPress={() => {
                dropFromInbox(item.id)
                toast({
                  text: 'Fica um aviso só.',
                  undo: () => {
                    backToInbox(item)
                  },
                })
              }}
            />
          </View>
        </View>
      </Card>
    </Animated.View>
  )
}

function NoticeCard({
  item,
  entry,
  today,
  busy,
  onLaunch,
  onChoose,
}: {
  item: InboxItem
  entry: NoticeEntry
  today: string
  busy: boolean
  onLaunch: () => void
  onChoose: (part: NoticeChoice) => void
}) {
  const { accounts, categories } = useLedgerData()
  const openEntry = useOpenEntry()
  const sheet = useSheet()
  const toast = useToast()
  const { draft } = entry
  const bank = BANK_APPS.find((b) => b.id === item.app)?.name
  const category = categories.find((c) => c.id === draft.categoryId) ?? null
  const account = accounts.find((a) => a.id === draft.accountId) ?? null
  const look = lookOf(category)
  const accountLook = account === null ? null : ACCOUNT_LOOKS[account.kind]
  const adjust = () => {
    openEntry({
      start: draft,
      onSaved: () => {
        finishInInbox(item.id)
      },
    })
  }
  return (
    <Animated.View layout={LinearTransition} exiting={FadeOut.duration(motion.quick)}>
      <Card>
        <View style={styles.head}>
          <View style={styles.flex}>
            <Txt as="headline" numberOfLines={2}>
              {draft.description === '' ? 'Sem nome' : draft.description}
            </Txt>
            <Txt as="footnote" tone="sub">
              {[
                noticeKind(item),
                bank,
                relativeDay(item.on, today),
                item.installments === undefined ? undefined : `${String(item.installments)}×`,
              ]
                .filter((part) => part !== undefined)
                .join(', ')}
            </Txt>
          </View>
          <RowMoney cents={item.kind === 'income' ? item.cents : -item.cents} />
        </View>
        <View style={styles.chips}>
          <Chip
            title={category === null ? 'Escolher categoria' : categoryLabel(category, categories)}
            icon={look.icon}
            tint={look.tint}
            label={`Categoria: ${category?.name ?? 'nenhuma'}. Toque para mudar.`}
            onPress={() => {
              sheet.open({
                title: 'Categoria',
                body: (
                  <PickCategory
                    kind={item.kind}
                    value={draft.categoryId}
                    onChange={(categoryId) => {
                      onChoose({ categoryId })
                    }}
                  />
                ),
              })
            }}
          />
          <Chip
            title={account?.name ?? 'Escolher conta'}
            {...(accountLook !== null && { icon: accountLook.icon, tint: accountLook.tint })}
            label={`Conta: ${account?.name ?? 'nenhuma'}. Toque para mudar.`}
            onPress={() => {
              sheet.open({
                title: 'Conta',
                body: (
                  <AccountPicker
                    value={draft.accountId}
                    accounts={accounts.filter((a) => a.archivedAt === null)}
                    onChange={(accountId) => {
                      onChoose({ accountId })
                      sheet.close()
                    }}
                  />
                ),
              })
            }}
          />
        </View>
        <View style={styles.buttons}>
          <View style={styles.flex}>
            <Button
              kind="quiet"
              title="Ignorar"
              disabled={busy}
              onPress={() => {
                dropFromInbox(item.id)
                toast({
                  text: 'Aviso ignorado.',
                  undo: () => {
                    backToInbox(item)
                  },
                })
              }}
            />
          </View>
          <View style={styles.flex}>
            {/* Completo, lança daqui mesmo. Faltando algo, abre a tela já preenchida. */}
            <Button
              title={entry.ready ? 'Lançar' : 'Completar'}
              label={`${entry.ready ? 'Lançar' : 'Completar'} ${draft.description}, ${formatBRL(item.cents)}`}
              disabled={busy}
              onPress={entry.ready ? onLaunch : adjust}
            />
          </View>
        </View>
      </Card>
    </Animated.View>
  )
}

function PickCategory({
  kind,
  value,
  onChange,
}: {
  kind: 'expense' | 'income'
  value: string | null
  onChange: (id: string | null) => void
}) {
  const { categories } = useLedgerData()
  const { close } = useSheet()
  const [id, setId] = useState(value)
  return (
    <CategoryPicker
      kind={kind}
      value={id}
      onChange={(next) => {
        setId(next?.id ?? null)
        onChange(next?.id ?? null)
        // Mãe com subcategorias fica aberta para escolher a filha.
        if (next === null || !categories.some((c) => c.parentId === next.id)) close()
      }}
    />
  )
}

const OFF = { on: false, allowed: false, apps: [] as string[] }

function Setup({ isDemo }: { isDemo: boolean }) {
  const { session } = useAuth()
  const owner = session?.email ?? null
  const [state, setState] = useState(() => phone?.noticeState() ?? OFF)
  const [banks] = useState(() => phone?.installedApps(BANK_APPS.map((b) => b.id)) ?? [])
  useEffect(() => {
    // Voltou dos ajustes do Android: pode ter liberado, ou tirado, o acesso.
    const listener = AppState.addEventListener('change', (now) => {
      if (now === 'active' && phone !== null) setState(phone.noticeState())
    })
    return () => {
      listener.remove()
    }
  }, [])

  const choose = (id: string, wanted: boolean) => {
    const apps = wanted ? [...state.apps, id] : state.apps.filter((a) => a !== id)
    phone?.setNotices(apps.length > 0, apps)
    setState(phone?.noticeState() ?? OFF)
    if (wanted && owner !== null) void collectNotices(owner)
  }

  return (
    <>
      <Section title="Como funciona">
        <Card style={styles.card}>
          <View style={styles.why}>
            <ShieldCheck size={22} color={color.income} />
            <Txt style={styles.flex}>
              O Fin4n lê o aviso de compra que o banco manda para este celular e deixa o lançamento
              pronto. Nada é lançado sem você confirmar.
            </Txt>
          </View>
          <Txt as="subhead" tone="sub">
            Só leio os bancos que você escolher, e só aviso com valor. Mensagem com código ou senha
            é descartada. O aviso espera na área privada do Fin4n até você abrir o app; aí ficam só
            o valor, a loja e o dia, cifrados, até você lançar ou ignorar.
          </Txt>
          <Txt as="subhead" tone="sub">
            A permissão do Android vale para os avisos de todos os aplicativos. Quem separa os
            bancos é o Fin4n.
          </Txt>
        </Card>
      </Section>
      {isDemo || phone === null ? (
        <Txt as="footnote" tone="sub" align="center" style={styles.foot}>
          {isDemo
            ? 'Na demonstração, os avisos são inventados. Com a sua conta, você escolhe os bancos aqui.'
            : 'Instale a versão mais nova do Fin4n para usar.'}
        </Txt>
      ) : (
        <>
          {state.on && !state.allowed && <Allow />}
          <Section title="Bancos que posso ler">
            {banks.length === 0 ? (
              <Txt tone="sub">Não achei nenhum banco conhecido neste celular.</Txt>
            ) : (
              <Group>
                {banks.map((bank) => (
                  <SwitchRow
                    key={bank.id}
                    inset
                    leading={<Tile icon={Landmark} tint={chart[3]} />}
                    title={bank.name}
                    value={state.apps.includes(bank.id)}
                    onChange={(wanted) => {
                      choose(bank.id, wanted)
                    }}
                  />
                ))}
              </Group>
            )}
          </Section>
          {state.on && (
            <View style={[styles.gutter, styles.off]}>
              <Button
                kind="quiet"
                title="Desligar e apagar os avisos"
                onPress={() => {
                  phone?.setNotices(false, [])
                  setState(phone?.noticeState() ?? OFF)
                }}
              />
            </View>
          )}
        </>
      )}
    </>
  )
}

/** A permissão é dada nos ajustes do Android, e APK de fora da loja tem um passo a mais. */
function Allow() {
  return (
    <Section title="Falta liberar no Android">
      <Card style={styles.card}>
        <Txt>
          Toque em Liberar, procure “Fin4n: compras do banco” na lista e ligue o acesso às
          notificações.
        </Txt>
        <Button title="Liberar" onPress={() => phone?.openNoticeSettings()} />
        <Txt as="subhead" tone="sub">
          Se o Android disser “Configuração restrita”, abra a página do aplicativo, toque nos três
          pontinhos do canto e em “Permitir configurações restritas”. Depois volte aqui.
        </Txt>
        <Button
          kind="quiet"
          title="Abrir a página do aplicativo"
          onPress={() => phone?.openAppSettings()}
        />
      </Card>
    </Section>
  )
}

const styles = StyleSheet.create({
  gutter: { paddingHorizontal: space.gutter },
  stack: { gap: 12 },
  flex: { flex: 1 },
  head: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  ask: { marginTop: 10 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 },
  buttons: { flexDirection: 'row', gap: 10, marginTop: 14 },
  card: { gap: 12 },
  why: { flexDirection: 'row', gap: 12 },
  foot: { marginTop: 16, paddingHorizontal: space.gutter + 12 },
  off: { marginTop: 16 },
})
