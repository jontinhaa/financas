/** Apps conectados (ADR 0030 e 0031): ver quem lê e lança em nome da pessoa, e cortar. */
import type { Connection } from '@financas/app-data/connect/data/connectGateway.ts'
import { CONNECTED_APPS_TEXTS as T } from '@financas/app-data/connect/texts.ts'
import { useLoad } from '@financas/app-data/lib/useLoad.ts'
import { openURL } from 'expo-linking'
import { useCallback, useState } from 'react'
import { Share, StyleSheet, View } from 'react-native'

import { chart } from '../../theme/tokens.ts'
import { Button, Card, Group, LinkButton, Row, Section, Tile } from '../../ui/blocks.tsx'
import { haptic } from '../../ui/haptics.ts'
import { Plug } from '../../ui/icons.ts'
import { PushScreen } from '../../ui/PushScreen.tsx'
import { useSheet } from '../../ui/Sheet.tsx'
import { ScreenSkeleton } from '../../ui/Skeleton.tsx'
import { Step } from '../../ui/Step.tsx'
import { Txt } from '../../ui/Txt.tsx'
import { onMoment } from '../ledger/days.ts'
import { useConnections } from '../session/SessionRoot.tsx'

const nameOf = (connection: Connection) => connection.name ?? 'App sem nome'

/** O corte no banco valeu, mas o consentimento no Auth ficou: falta terminar. */
type Notice = { kind: 'done'; name: string } | { kind: 'half'; clientId: string; name: string }

export function ConnectedAppsScreen() {
  return (
    <PushScreen title={T.title}>
      <Connections />
    </PushScreen>
  )
}

function Connections() {
  const connect = useConnections()
  const sheet = useSheet()
  const load = useCallback(() => connect.listConnections(), [connect])
  const { result, reload } = useLoad('apps-conectados', load)
  const [notice, setNotice] = useState<Notice | null>(null)
  const [finishing, setFinishing] = useState(false)

  const finish = async (clientId: string, name: string) => {
    if (finishing) return
    setFinishing(true)
    const forgot = await connect.forgetConsent(clientId)
    setFinishing(false)
    if (forgot.ok) haptic.done()
    else haptic.reject()
    setNotice(forgot.ok ? { kind: 'done', name } : { kind: 'half', clientId, name })
  }

  return (
    <>
      <Section first>
        <Txt tone="sub">{T.description}</Txt>
      </Section>
      {notice !== null && (
        <Section>
          <Card style={styles.card}>
            <Txt accessibilityLiveRegion="polite">
              {notice.kind === 'done' ? T.cutDone(notice.name) : T.cutHalf}
            </Txt>
            {notice.kind === 'half' && (
              <Button
                title={finishing ? T.finishing : T.finish}
                disabled={finishing}
                onPress={() => void finish(notice.clientId, notice.name)}
              />
            )}
          </Card>
        </Section>
      )}
      {result === null ? (
        <ScreenSkeleton />
      ) : !result.ok ? (
        <Section>
          <Card style={styles.card}>
            <Txt accessibilityLiveRegion="polite">{T.loadError}</Txt>
            <Button kind="quiet" title={T.retry} onPress={reload} />
          </Card>
        </Section>
      ) : result.value.length === 0 ? (
        <HowTo />
      ) : (
        <Section footer="Toque no app para cortar o acesso. Sair da conta não corta.">
          <Group>
            {result.value.map((connection) => (
              <Row
                key={connection.clientId}
                leading={<Tile icon={Plug} tint={chart[4]} />}
                title={nameOf(connection)}
                detail={`Conectado ${onMoment(connection.approvedAt)}`}
                chevron
                onPress={() => {
                  sheet.open({
                    title: nameOf(connection),
                    body: (
                      <Cut
                        connection={connection}
                        onCut={(next) => {
                          setNotice(next)
                          sheet.close()
                          reload()
                        }}
                      />
                    ),
                  })
                }}
              />
            ))}
          </Group>
        </Section>
      )}
      <Address url={connect.connectorUrl} />
    </>
  )
}

/**
 * Corta a concessão primeiro, que vale na hora, e depois esquece o consentimento no Auth:
 * sem isso, ele aprovaria sozinho a próxima conexão.
 */
function Cut({ connection, onCut }: { connection: Connection; onCut: (next: Notice) => void }) {
  const connect = useConnections()
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const name = nameOf(connection)
  const cut = async () => {
    if (busy) return
    setBusy(true)
    setFailed(false)
    const revoked = await connect.revoke(connection.clientId)
    if (!revoked.ok) {
      haptic.reject()
      setBusy(false)
      setFailed(true)
      return
    }
    const forgot = await connect.forgetConsent(connection.clientId)
    haptic.done()
    onCut(
      forgot.ok ? { kind: 'done', name } : { kind: 'half', clientId: connection.clientId, name },
    )
  }
  return (
    <View style={styles.card}>
      <Txt>{T.confirmCut(name)}</Txt>
      {failed && (
        <Txt tone="expenseText" accessibilityLiveRegion="assertive">
          {T.cutError}
        </Txt>
      )}
      <Button
        kind="danger"
        title={busy ? T.cutting : T.cut}
        disabled={busy}
        onPress={() => void cut()}
      />
    </View>
  )
}

/** Conectar é no computador: o claude.ai abre a aprovação no navegador dele. */
function HowTo() {
  return (
    <Section title="Nenhum app conectado" detail="Para conectar o Claude, use um computador">
      <Card style={styles.card}>
        {[
          T.steps[0],
          T.steps[1],
          'Toque em Conectar e aprove no navegador. Depois, o Fin4n aparece também no app do Claude no celular.',
        ].map((step, i) => (
          <Step key={step} number={i + 1} text={step} />
        ))}
        <LinkButton
          title={T.guide}
          onPress={() => void openURL(T.guideUrl).catch(() => undefined)}
        />
      </Card>
    </Section>
  )
}

/** Endereço técnico: só interessa a quem está conectando, então abre a pedido. */
function Address({ url }: { url: string }) {
  const sheet = useSheet()
  return (
    <Section>
      <Group>
        <Row
          title="Avançado"
          detail="O endereço que o Claude pede ao conectar"
          chevron
          onPress={() => {
            sheet.open({
              title: T.addressTitle,
              body: (
                <View style={styles.card}>
                  <Txt as="subhead" selectable>
                    {url}
                  </Txt>
                  <Button
                    kind="quiet"
                    title="Mandar para o computador"
                    onPress={() => void Share.share({ message: url }).catch(() => undefined)}
                  />
                  <Txt as="footnote" tone="sub">
                    O Claude Code do computador não aparece na lista, porque entra com a sua conta.
                    Para cortar, use Sair de todos os aparelhos, em Segurança.
                  </Txt>
                </View>
              ),
            })
          }}
        />
      </Group>
    </Section>
  )
}

const styles = StyleSheet.create({
  card: { gap: 14 },
})
