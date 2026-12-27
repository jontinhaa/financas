/** Escolher os avisos. Nada liga sozinho, e a permissão só é pedida no primeiro que a pessoa liga. */
import type { AlertSettings } from '@financas/app-data/alerts/planAlerts.ts'
import { useLedgerGateway } from '@financas/app-data/ledger/session/useLedger.ts'
import { useCallback, useEffect, useState } from 'react'
import { AppState, Linking, StyleSheet, View } from 'react-native'

import { useValuesHidden } from '../../lib/privacy.ts'
import { chart, color, space } from '../../theme/tokens.ts'
import { Button, Card, Group, Section, Tile } from '../../ui/blocks.tsx'
import { Chip, ChipRow } from '../../ui/Chip.tsx'
import { Calendar, CalendarClock, Flag, Moon, Wallet } from '../../ui/icons.ts'
import { PushScreen } from '../../ui/PushScreen.tsx'
import { Segmented } from '../../ui/Segmented.tsx'
import { SwitchRow } from '../../ui/SwitchRow.tsx'
import { useToast } from '../../ui/Toast.tsx'
import { Txt } from '../../ui/Txt.tsx'
import { useAction } from '../../ui/useAction.ts'
import { useSessionMode } from '../session/SessionRoot.tsx'
import { WatcherChoices } from '../watch/WatchersScreen.tsx'
import { useWatchers } from '../watch/useWatchers.ts'
import {
  alertPermission,
  askAlertPermission,
  canAlert,
  sendTestAlert,
  type Permission,
} from './device.ts'
import { anyAlert, setAlertSettings, useAlertSettings } from './settings.ts'

const HOURS = [7, 8, 9, 12, 18] as const

function usePermission() {
  const [permission, setPermission] = useState<Permission>(canAlert() ? 'ask' : 'missing')
  const check = useCallback(() => {
    void alertPermission().then(setPermission)
  }, [])
  useEffect(() => {
    check()
    // Voltou dos ajustes do Android: pode ter liberado lá.
    const listener = AppState.addEventListener('change', (state) => {
      if (state === 'active') check()
    })
    return () => {
      listener.remove()
    }
  }, [check])
  return { permission, check }
}

export function AlertsScreen() {
  const settings = useAlertSettings()
  const hidden = useValuesHidden()
  const { isDemo } = useSessionMode()
  const toast = useToast()
  const { permission, check } = usePermission()
  const gateway = useLedgerGateway()
  const { result: watchers, reload } = useWatchers()
  const closing =
    watchers?.ok === true
      ? watchers.value.monitors.find((m) => m.monitorKey === 'monthly_close')
      : undefined
  const { run } = useAction()
  const missing = permission === 'missing'
  const blocked = permission === 'blocked'

  const allowed = async () => {
    if (permission === 'granted') return true
    const granted = await askAlertPermission()
    check()
    if (!granted) {
      toast({ tone: 'problem', text: 'Sem a permissão do Android, os avisos não chegam.' })
    }
    return granted
  }
  const change = (next: Partial<AlertSettings>, turnsOn: boolean) => {
    if (!turnsOn) {
      setAlertSettings(next)
      return
    }
    void allowed().then((yes) => {
      if (yes) setAlertSettings(next)
    })
  }

  const closeOnPhone = settings.close && !missing
  const closeInApp = closing?.enabled === true
  /** Um interruptor para os dois caminhos: desligou, não chega por nenhum. */
  const changeClose = (on: boolean) => {
    // Desligar vale mesmo sem o módulo: um APK que o traga não pode ligar de volta sozinho.
    if (!on || !missing) change({ close: on }, on)
    if (closing !== undefined && closing.enabled !== on) {
      void run(
        () => gateway.setMonitorEnabled(closing.id, on),
        on ? 'O fechamento volta a avisar.' : 'O fechamento não avisa mais.',
      ).then(reload)
    }
  }

  return (
    <PushScreen title="Avisos">
      {(missing || blocked) && (
        <View style={styles.gutter}>
          <Card style={styles.card}>
            <Txt as="headline">
              {missing ? 'Este aplicativo ainda não avisa' : 'Os avisos estão bloqueados'}
            </Txt>
            <Txt as="subhead" tone="sub">
              {missing
                ? 'Instale a versão mais nova do Fin4n para ligar os avisos.'
                : 'Você recusou a permissão no Android. Dá para liberar nos ajustes do celular, em Notificações.'}
            </Txt>
            {blocked && (
              <Button
                kind="quiet"
                title="Abrir os ajustes do celular"
                onPress={() => void Linking.openSettings()}
              />
            )}
          </Card>
        </View>
      )}
      <Section
        first={!missing && !blocked}
        title="Me avise no celular"
        footer="Quem avisa é o próprio celular, com os dados da última vez que você abriu o app."
      >
        <Group>
          <SwitchRow
            inset
            leading={<Tile icon={CalendarClock} tint={chart[0]} />}
            title="Contas e faturas"
            detail="Antes de vencer, no dia e, se ficar em aberto, no dia seguinte"
            value={settings.bills && !missing}
            disabled={missing}
            onChange={(bills) => {
              change({ bills }, bills)
            }}
          />
          <SwitchRow
            inset
            leading={<Tile icon={Calendar} tint={chart[2]} />}
            title="Sua semana"
            detail="Toda segunda"
            value={settings.week && !missing}
            disabled={missing}
            onChange={(week) => {
              change({ week }, week)
            }}
          />
          <SwitchRow
            inset
            leading={<Tile icon={Flag} tint={chart[5]} />}
            title="Fechamento do mês"
            detail={`No dia 1º. ${
              closeOnPhone && closeInApp
                ? 'No celular e no app'
                : closeOnPhone
                  ? 'No celular'
                  : closeInApp
                    ? 'No app'
                    : 'No celular e no app'
            }${closeInApp && watchers?.ok === true && watchers.value.linked && closing.channel === 'telegram' ? ' e no Telegram' : ''}`}
            value={closeOnPhone || closeInApp}
            disabled={missing && closing === undefined}
            onChange={changeClose}
          />
          <SwitchRow
            inset
            leading={<Tile icon={Moon} tint={chart[7]} />}
            title="Lembrar de lançar"
            detail="Toda noite, às 20h"
            value={settings.daily && !missing}
            disabled={missing}
            onChange={(daily) => {
              change({ daily }, daily)
            }}
          />
        </Group>
      </Section>

      {settings.bills && (
        <Section title="Antes do vencimento">
          <Segmented
            label="Quanto antes avisar"
            options={[
              { value: '1', label: '1 dia' },
              { value: '3', label: '3 dias' },
            ]}
            value={settings.daysBefore === 3 ? '3' : '1'}
            onChange={(days) => {
              setAlertSettings({ daysBefore: days === '3' ? 3 : 1 })
            }}
          />
        </Section>
      )}
      {(settings.bills || settings.week || settings.close) && (
        <Section title="A que horas">
          <View style={styles.bleed}>
            <ChipRow>
              {HOURS.map((hour) => (
                <Chip
                  key={hour}
                  title={`${String(hour)}h`}
                  label={`Às ${String(hour)} horas`}
                  selected={settings.hour === hour}
                  onPress={() => {
                    setAlertSettings({ hour })
                  }}
                />
              ))}
            </ChipRow>
          </View>
        </Section>
      )}
      {settings.bills && (
        <Section>
          <Group>
            <SwitchRow
              inset
              leading={<Tile icon={Wallet} tint={color.warning} />}
              title="Mostrar valores no aviso"
              detail={
                hidden
                  ? 'Os valores estão escondidos no app, então aqui também ficam'
                  : 'Aparece na tela bloqueada'
              }
              value={settings.amounts && !hidden}
              disabled={hidden}
              onChange={(amounts) => {
                setAlertSettings({ amounts })
              }}
            />
          </Group>
        </Section>
      )}
      {!missing && (
        <View style={[styles.gutter, styles.end]}>
          {isDemo && anyAlert(settings) && (
            <Txt as="footnote" tone="sub" align="center">
              Na demonstração as contas são inventadas, então só o aviso de teste chega.
            </Txt>
          )}
          <Button
            kind="quiet"
            title="Mandar um aviso de teste"
            onPress={() => {
              void allowed().then((yes) => {
                if (!yes) return
                void sendTestAlert()
                toast({ text: 'Chega em 5 segundos. Pode sair do app para ver.' })
              })
            }}
          />
        </View>
      )}
      <WatcherChoices />
    </PushScreen>
  )
}

const styles = StyleSheet.create({
  gutter: { paddingHorizontal: space.gutter },
  /** A fileira de horas já traz a margem dela. */
  bleed: { marginHorizontal: -space.gutter },
  card: { gap: 10 },
  end: { marginTop: space.section, gap: 12 },
})
