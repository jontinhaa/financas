/** O que os vigias viram nos lançamentos (ADR 0009). Abrir a tela marca como lido. */
import {
  buildAlertViews,
  type AlertView,
  type LoadedAlerts,
} from '@financas/app-data/alerts/domain/alertViews.ts'
import { loadAlerts } from '@financas/app-data/alerts/session/loadAlerts.ts'
import { ok } from '@financas/app-data/ledger/domain/errors.ts'
import type { Transaction } from '@financas/app-data/ledger/domain/types.ts'
import { useLedgerData, useLedgerGateway } from '@financas/app-data/ledger/session/useLedger.ts'
import { useLoad } from '@financas/app-data/lib/useLoad.ts'
import type { AlertAction } from '@financas/core'
import { useRouter, type Href } from 'expo-router'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { StyleSheet, View } from 'react-native'

import { color, space } from '../../theme/tokens.ts'
import { Card, Empty, Section, Tile } from '../../ui/blocks.tsx'
import { Bell, SlidersHorizontal, X } from '../../ui/icons.ts'
import { Press } from '../../ui/Press.tsx'
import { PushScreen } from '../../ui/PushScreen.tsx'
import { useSheet } from '../../ui/Sheet.tsx'
import { ScreenSkeleton } from '../../ui/Skeleton.tsx'
import { Txt } from '../../ui/Txt.tsx'
import { useAction } from '../../ui/useAction.ts'
import { momentText } from '../ledger/days.ts'
import { TransactionDetail } from '../ledger/TransactionDetail.tsx'
import { screenHref } from '../panels/places.ts'
import { Failure } from '../session/Failure.tsx'
import { WATCH_LOOKS } from './looks.ts'

const NONE: readonly AlertView[] = []

/** Os avisos que a pessoa ainda não abriu e que continuam valendo, do mais novo. */
export function useFreshAlerts(): readonly AlertView[] {
  const gateway = useLedgerGateway()
  const { accounts, categories, status } = useLedgerData()
  const load = useCallback(async () => {
    // Quase sempre não há nenhum: só lê os lançamentos quando há o que conferir.
    const count = await gateway.countUnreadAlerts()
    if (!count.ok) return count
    return count.value === 0 ? ok(null) : loadAlerts(gateway)
  }, [gateway])
  const { result } = useLoad('avisos-novos', load)
  const data = result?.ok === true ? result.value : null
  return useMemo(
    () =>
      data === null || status !== 'ready'
        ? NONE
        : buildAlertViews(data.alerts, { ...data, accounts, categories }).filter(
            (view) => view.unread && !view.outdated,
          ),
    [data, accounts, categories, status],
  )
}

export function WatchScreen() {
  const gateway = useLedgerGateway()
  const router = useRouter()
  const load = useCallback(() => loadAlerts(gateway), [gateway])
  const { result, reload } = useLoad('avisos-dos-vigias', load)
  return (
    <PushScreen
      title="Vigias"
      action={{
        icon: SlidersHorizontal,
        label: 'Escolher os vigias',
        onPress: () => {
          router.push('/avisos')
        },
      }}
    >
      {result === null && <ScreenSkeleton />}
      {result?.ok === false && <Failure error={result.error} onRetry={reload} />}
      {result?.ok === true && <Alerts data={result.value} onChanged={reload} />}
    </PushScreen>
  )
}

function Alerts({ data, onChanged }: { data: LoadedAlerts; onChanged: () => void }) {
  const gateway = useLedgerGateway()
  const { accounts, categories } = useLedgerData()
  /** Os novos de quando a tela abriu: a marca fica até a próxima visita. */
  const [fresh] = useState(
    () => new Set(data.alerts.filter((a) => a.readAt === null).map((a) => a.id)),
  )
  useEffect(() => {
    const unread = data.alerts.filter((a) => a.readAt === null).map((a) => a.id)
    if (unread.length > 0) void gateway.markAlertsRead(unread)
  }, [data, gateway])

  const views = useMemo(
    () => buildAlertViews(data.alerts, { ...data, accounts, categories }),
    [data, accounts, categories],
  )
  if (views.length === 0) {
    return (
      <Section first>
        <Empty
          icon={Bell}
          title="Nenhum aviso por aqui"
          text="Cobrança repetida, gasto fora do normal, teto chegando perto ou tarifa do banco: quando um vigia vir, aparece aqui."
        />
      </Section>
    )
  }
  return (
    <View style={styles.list}>
      {views.map((view) => (
        <AlertCard
          key={view.id}
          view={view}
          isNew={fresh.has(view.id)}
          transactions={data.transactions}
          onChanged={onChanged}
        />
      ))}
    </View>
  )
}

/** Para onde cada aviso leva aqui no app. */
function destination(action: AlertAction): { to: Href; label: string } | null {
  switch (action.kind) {
    case 'transaction':
      return null
    case 'budget':
      return { to: '/orcamento', label: 'Ver o orçamento' }
    case 'month':
      return { to: '/paineis', label: 'Ver os painéis' }
    case 'wish':
      return { to: '/planos', label: 'Ver os planos' }
    case 'recurring':
      return { to: '/contas-a-pagar', label: 'Ver as contas a pagar' }
    case 'xray':
      return { to: screenHref('raio-x'), label: 'Ver juros e tarifas' }
    case 'closing':
      return { to: '/fechamento', label: 'Fazer o fechamento' }
  }
}

function AlertCard({
  view,
  isNew,
  transactions,
  onChanged,
}: {
  view: AlertView
  isNew: boolean
  transactions: readonly Transaction[]
  onChanged: () => void
}) {
  const gateway = useLedgerGateway()
  const router = useRouter()
  const sheet = useSheet()
  const { run } = useAction()
  const look = WATCH_LOOKS[view.monitorKey]
  const { action } = view
  const entry =
    action.kind === 'transaction' ? transactions.find((t) => t.id === action.id) : undefined
  const place = destination(action)
  return (
    <Card style={styles.card}>
      <View style={styles.head}>
        <Tile icon={look.icon} tint={view.outdated ? color.sub : look.tint} />
        {/* A notícia primeiro; quem viu e quando, embaixo. */}
        <View style={styles.who}>
          <Txt as="headline" tone={view.outdated ? 'sub' : 'ink'}>
            {view.title}
          </Txt>
          <Txt as="footnote" tone="sub">
            {isNew && !view.outdated && (
              <Txt as="footnote" tone="warning">
                Novo ·{' '}
              </Txt>
            )}
            {/* O assunto diz o que é; o bicho é só o apelido de quem viu. */}
            {look.title}, {momentText(view.createdAt)} · {view.personaName}
          </Txt>
        </View>
        <Press
          style={styles.close}
          accessibilityLabel={`Dispensar: ${view.title}`}
          onPress={() =>
            void run(() => gateway.dismissAlert(view.id), 'Aviso dispensado.').then((done) => {
              if (done) onChanged()
            })
          }
        >
          <X size={18} color={color.sub} />
        </Press>
      </View>
      <Txt as="subhead">{view.body}</Txt>
      {entry !== undefined && (
        <Action
          title="Ver o lançamento"
          onPress={() => {
            sheet.open({ title: 'Lançamento', body: <TransactionDetail transaction={entry} /> })
          }}
        />
      )}
      {place !== null && (
        <Action
          title={place.label}
          onPress={() => {
            router.push(place.to)
          }}
        />
      )}
    </Card>
  )
}

function Action({ title, onPress }: { title: string; onPress: () => void }) {
  return (
    <Press style={styles.action} onPress={onPress}>
      <Txt as="subheadMedium" tone="link">
        {title}
      </Txt>
    </Press>
  )
}

const styles = StyleSheet.create({
  list: { gap: 12, paddingHorizontal: space.gutter },
  card: { gap: 12 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  who: { flex: 1, gap: 1 },
  close: {
    width: space.touch,
    height: space.touch,
    marginRight: -12,
    marginTop: -8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  action: { minHeight: space.touch, justifyContent: 'center', marginVertical: -8 },
})
