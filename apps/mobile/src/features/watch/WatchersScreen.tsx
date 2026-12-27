/** Os vigias dentro de Avisos: ligar, desligar e escolher quais também vão ao Telegram. */
import type { MonitorSetting } from '@financas/app-data/ledger/domain/types.ts'
import { useLedgerGateway } from '@financas/app-data/ledger/session/useLedger.ts'
import { PERSONAS } from '@financas/core'
import { useRouter } from 'expo-router'

import { chart } from '../../theme/tokens.ts'
import { Group, Row, Section, Tile } from '../../ui/blocks.tsx'
import { Send } from '../../ui/icons.ts'
import { ScreenSkeleton } from '../../ui/Skeleton.tsx'
import { SwitchRow } from '../../ui/SwitchRow.tsx'
import { useAction } from '../../ui/useAction.ts'
import { Failure } from '../session/Failure.tsx'
import { WATCH_LOOKS } from './looks.ts'
import { useWatchers } from './useWatchers.ts'

export function WatcherChoices() {
  const { result, reload } = useWatchers()
  if (result === null) return <ScreenSkeleton />
  if (!result.ok) return <Failure error={result.error} onRetry={reload} />
  // O fechamento tem a linha dele em Avisos, com o celular junto: um assunto, um interruptor.
  const monitors = result.value.monitors.filter((m) => m.monitorKey !== 'monthly_close')
  return <Watchers monitors={monitors} linked={result.value.linked} onChanged={reload} />
}

function Watchers({
  monitors,
  linked,
  onChanged,
}: {
  monitors: readonly MonitorSetting[]
  linked: boolean
  onChanged: () => void
}) {
  const gateway = useLedgerGateway()
  const router = useRouter()
  const { run, saving } = useAction()
  const on = monitors.filter((m) => m.enabled)
  return (
    <>
      <Section
        title="O que os vigias olham"
        detail="Avisam dentro do app"
        footer="Eles olham os seus lançamentos a cada 15 minutos, com regras fixas. Sem IA."
      >
        <Group>
          {monitors.map((monitor) => {
            const persona = PERSONAS[monitor.monitorKey]
            const look = WATCH_LOOKS[monitor.monitorKey]
            return (
              <SwitchRow
                key={monitor.id}
                inset
                leading={<Tile icon={look.icon} tint={look.tint} />}
                title={look.title}
                detail={`${persona.name}: ${look.watches}. ${linked && monitor.channel === 'telegram' ? 'No app e no Telegram' : 'No app'}`}
                value={monitor.enabled}
                disabled={saving}
                onChange={(enabled) =>
                  void run(
                    () => gateway.setMonitorEnabled(monitor.id, enabled),
                    enabled ? `${persona.name} está de olho.` : `${persona.name} não avisa mais.`,
                  ).then(onChanged)
                }
              />
            )
          })}
        </Group>
      </Section>
      {linked && on.length > 0 ? (
        <Section title="Também no Telegram" detail="Além de aparecer aqui no app">
          <Group inset={16}>
            {on.map((monitor) => {
              const persona = PERSONAS[monitor.monitorKey]
              const { title } = WATCH_LOOKS[monitor.monitorKey]
              return (
                <SwitchRow
                  key={monitor.id}
                  inset
                  title={title}
                  label={`${title} no Telegram`}
                  value={monitor.channel === 'telegram'}
                  disabled={saving}
                  onChange={(value) =>
                    void run(
                      () => gateway.setMonitorChannel(monitor.id, value ? 'telegram' : 'app'),
                      value
                        ? `${persona.name} também avisa no Telegram.`
                        : `${persona.name} avisa só no app.`,
                    ).then(onChanged)
                  }
                />
              )
            })}
          </Group>
        </Section>
      ) : (
        !linked && (
          <Section>
            <Group>
              <Row
                leading={<Tile icon={Send} tint={chart[0]} />}
                title="Receber no Telegram"
                detail="Vincule o bot uma vez só"
                chevron
                onPress={() => {
                  router.push('/telegram')
                }}
              />
            </Group>
          </Section>
        )
      )}
    </>
  )
}
