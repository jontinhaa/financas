/**
 * A parte do Android: permissão, agenda e toque. O pacote só carrega se este APK
 * tiver o módulo dentro; sem ele, a tela diz que falta atualizar.
 */
import {
  ALERT_ROUTES,
  type AlertRoute,
  type PlannedAlert,
} from '@financas/app-data/alerts/planAlerts.ts'
import { requireOptionalNativeModule } from 'expo'
import { Platform } from 'react-native'

type Kit = typeof import('expo-notifications')

const CHANNEL = 'lembretes'
let kit: Promise<Kit | null> | null = null

export const canAlert = () => requireOptionalNativeModule('ExpoNotificationScheduler') !== null

function load(): Promise<Kit | null> {
  if (!canAlert()) return Promise.resolve(null)
  kit ??= import('expo-notifications')
    .then(async (n) => {
      n.setNotificationHandler({
        handleNotification: () =>
          Promise.resolve({
            shouldShowBanner: true,
            shouldShowList: true,
            shouldPlaySound: false,
            shouldSetBadge: false,
          }),
      })
      if (Platform.OS === 'android') {
        await n.setNotificationChannelAsync(CHANNEL, {
          name: 'Lembretes',
          description: 'Contas, fatura, semana e fechamento do mês',
          importance: n.AndroidImportance.DEFAULT,
          // Quem esconde conteúdo na tela bloqueada não vê nem o nome da conta.
          lockscreenVisibility: n.AndroidNotificationVisibility.PRIVATE,
        })
      }
      return n
    })
    .catch(() => null)
  return kit
}

export type Permission = 'granted' | 'ask' | 'blocked' | 'missing'

export async function alertPermission(): Promise<Permission> {
  const n = await load()
  if (n === null) return 'missing'
  const { granted, canAskAgain } = await n.getPermissionsAsync()
  return granted ? 'granted' : canAskAgain ? 'ask' : 'blocked'
}

export async function askAlertPermission(): Promise<boolean> {
  const n = await load()
  if (n === null) return false
  return (await n.requestPermissionsAsync()).granted
}

const contentOf = (alert: Omit<PlannedAlert, 'at' | 'id'>) => ({
  title: alert.title,
  body: alert.body,
  data: { route: alert.route },
})

let queue: Promise<void> = Promise.resolve()

/** Troca a agenda inteira. Um pedido por vez: dois juntos deixariam aviso velho para trás. */
export function replaceAlerts(alerts: readonly PlannedAlert[]): Promise<void> {
  queue = queue
    .then(async () => {
      const n = await load()
      if (n === null) return
      const wanted = new Set(alerts.map((a) => a.id))
      const old = await n.getAllScheduledNotificationsAsync()
      await Promise.all(
        old
          .filter((s) => !wanted.has(s.identifier))
          .map((s) => n.cancelScheduledNotificationAsync(s.identifier)),
      )
      // Mesma chave troca o que estava lá, então um valor novo entra sem repetir o aviso.
      for (const alert of alerts) {
        await n.scheduleNotificationAsync({
          identifier: alert.id,
          content: contentOf(alert),
          trigger: {
            type: n.SchedulableTriggerInputTypes.DATE,
            date: alert.at,
            channelId: CHANNEL,
          },
        })
      }
    })
    .catch(() => undefined)
  return queue
}

/** Saiu da conta: nem o que está agendado, nem o que já apareceu. */
export async function clearAlerts(): Promise<void> {
  await replaceAlerts([])
  const n = await load()
  await n?.dismissAllNotificationsAsync().catch(() => undefined)
}

/** Um aviso de exemplo, para ver como chega. */
export async function sendTestAlert(): Promise<void> {
  const n = await load()
  await n?.scheduleNotificationAsync({
    identifier: 'teste',
    content: contentOf({
      title: 'É assim que eu aviso',
      body: 'Toque e eu abro a tela certa, como nas contas a pagar.',
      route: '/contas-a-pagar',
    }),
    trigger: {
      type: n.SchedulableTriggerInputTypes.TIME_INTERVAL,
      seconds: 5,
      channelId: CHANNEL,
    },
  })
}

const routeOf = (data: Record<string, unknown> | undefined): AlertRoute | null =>
  ALERT_ROUTES.find((r) => r === data?.route) ?? null

/** Toque num aviso, inclusive o que abriu o app do zero. */
export function onAlertOpened(open: (route: AlertRoute) => void): () => void {
  let stop: (() => void) | null = null
  let stopped = false
  void load().then((n) => {
    if (n === null || stopped) return
    const handle = (data: Record<string, unknown> | undefined) => {
      n.clearLastNotificationResponse()
      const route = routeOf(data)
      if (route !== null) open(route)
    }
    const first = n.getLastNotificationResponse()
    if (first !== null) handle(first.notification.request.content.data)
    const listener = n.addNotificationResponseReceivedListener((response) => {
      handle(response.notification.request.content.data)
    })
    stop = () => {
      listener.remove()
    }
  })
  return () => {
    stopped = true
    stop?.()
  }
}
