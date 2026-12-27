/**
 * A peça nativa do app (modules/phone): widget, atalhos, avisos do banco e instalador.
 * null = este APK é de antes dela, ou não é Android. Cada tela explica o que falta.
 */
import { requireOptionalNativeModule } from 'expo'

export interface Phone {
  setWidget: (title: string | null, value: string | null, day: string | null) => void
  pinWidget: () => boolean
  setShortcuts: (items: { path: string; title: string }[]) => void
  noticeState: () => { on: boolean; allowed: boolean; apps: string[] }
  setNotices: (on: boolean, apps: string[]) => void
  openNoticeSettings: () => void
  openAppSettings: () => void
  installedApps: (ids: string[]) => { id: string; name: string }[]
  readNotices: () => string
  dropNotices: (ids: string[]) => void
  /** Falta no APK de antes dela. */
  hideInRecents?: (on: boolean) => void
  canInstall: () => boolean
  openInstallSettings: () => void
  sha256: (uri: string) => Promise<string>
  install: (contentUri: string) => void
}

export const phone: Phone | null = requireOptionalNativeModule<Phone>('Fin4nPhone')
