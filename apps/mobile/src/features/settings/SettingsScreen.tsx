import { useAuth } from '@financas/app-data/auth/session/useAuth.ts'
import { getEnrolledLevelAsync, SecurityLevel } from 'expo-local-authentication'
import { openURL } from 'expo-linking'
import { useRouter } from 'expo-router'
import { useEffect, useState } from 'react'
import { StyleSheet, View } from 'react-native'

import { prefs } from '../../lib/deviceStorage.ts'
import { env } from '../../lib/env.ts'
import { phone } from '../../lib/phone.ts'
import { setValuesHidden, useValuesHidden } from '../../lib/privacy.ts'
import { chart, color, space } from '../../theme/tokens.ts'
import { Button, Group, Row, Section, Tile } from '../../ui/blocks.tsx'
import { useGlassSettings } from '../../ui/glassMode.tsx'
import {
  Bell,
  Binoculars,
  EyeOff,
  FileText,
  Fingerprint,
  House,
  Landmark,
  Layers,
  LayoutGrid,
  Plug,
  Send,
  ShieldCheck,
  Smartphone,
  UserRound,
  Wallet,
} from '../../ui/icons.ts'
import { KorakiLogo } from '../../ui/KorakiLogo.tsx'
import { Press } from '../../ui/Press.tsx'
import { PushScreen } from '../../ui/PushScreen.tsx'
import { Segmented } from '../../ui/Segmented.tsx'
import { SwitchRow } from '../../ui/SwitchRow.tsx'
import { useToast } from '../../ui/Toast.tsx'
import { Txt } from '../../ui/Txt.tsx'
import { anyAlert, useAlertSettings } from '../alerts/settings.ts'
import { readLockAfter, type LockAfter } from '../lock/idle.ts'
import { LOCK_PREF } from '../lock/LockGate.tsx'
import { setWidgetValue, useWidgetValue } from '../phone/widget.ts'
import { AiSwitch } from './AiSwitch.tsx'
import { LeaveAccount } from '../sync/LeaveAccount.tsx'
import { useUpdate } from '../update/updates.ts'
import { useSessionMode } from '../session/SessionRoot.tsx'

/** Tempo fora do app até pedir a digital. */
function LockTime() {
  const [after, setAfter] = useState<LockAfter>(() => readLockAfter(prefs.get(LOCK_PREF)))
  /** null = ainda conferindo. */
  const [locked, setLocked] = useState<boolean | null>(null)
  useEffect(() => {
    void getEnrolledLevelAsync()
      .then((level) => level !== SecurityLevel.NONE)
      .catch(() => true)
      .then(setLocked)
  }, [])
  return (
    <View style={styles.lock}>
      <View style={styles.lockHead}>
        <Tile icon={Fingerprint} tint={color.income} />
        <View style={styles.text}>
          <Txt as="bodyMedium">Digital ou senha da tela</Txt>
          <Txt as="footnote" tone="sub">
            {locked === false
              ? 'Seu celular está sem bloqueio de tela. Ligue um nos ajustes do Android para o Fin4n usar.'
              : 'Sempre ao abrir. Ao voltar de outro app, depois de:'}
          </Txt>
        </View>
      </View>
      {locked !== false && (
        <Segmented
          label="Pedir a digital ao voltar depois de"
          options={[
            { value: 'agora', label: 'Na hora' },
            { value: '2', label: '2 minutos' },
            { value: '10', label: '10 minutos' },
          ]}
          value={after}
          onChange={(value) => {
            prefs.set(LOCK_PREF, value)
            setAfter(value)
          }}
        />
      )}
    </View>
  )
}

export function SettingsScreen() {
  const router = useRouter()
  const hidden = useValuesHidden()
  const alerts = useAlertSettings()
  const widgetValue = useWidgetValue()
  const toast = useToast()
  const { release } = useUpdate()
  const { session } = useAuth()
  const { isDemo, endDemo } = useSessionMode()
  const { canBlur, wanted, setWanted } = useGlassSettings()

  return (
    <PushScreen title="Ajustes">
      <View style={styles.first}>
        <Group>
          <Row
            leading={<Tile icon={UserRound} tint={chart[0]} />}
            title={isDemo ? 'Demonstração' : 'Sua conta'}
            detail={isDemo ? 'Dados inventados, nada é salvo' : (session?.email ?? '')}
          />
          <Row
            leading={<Tile icon={ShieldCheck} tint={color.income} />}
            title="Segurança"
            detail="Senha, 2FA e sessões"
            chevron
            onPress={() => {
              router.push('/seguranca')
            }}
          />
          <Row
            leading={<Tile icon={FileText} tint={chart[5]} />}
            title="Seus dados"
            detail="Exportar, privacidade e excluir"
            chevron
            onPress={() => {
              router.push('/seus-dados')
            }}
          />
          <Row
            leading={<Tile icon={Plug} tint={chart[4]} />}
            title="Apps conectados"
            detail="Quem lê e lança aqui em seu nome"
            chevron
            onPress={() => {
              router.push('/apps-conectados')
            }}
          />
        </Group>
      </View>

      <Section title="Proteção">
        <Group>
          <LockTime />
          <SwitchRow
            inset
            leading={<Tile icon={EyeOff} tint={chart[2]} />}
            title="Esconder valores"
            detail="Ou toque no olho, no topo"
            value={hidden}
            onChange={setValuesHidden}
          />
        </Group>
      </Section>

      <Section title="Avisos e vigias">
        <Group>
          <Row
            leading={<Tile icon={Bell} tint={chart[0]} />}
            title="Avisos"
            detail={
              anyAlert(alerts) ? 'Ligados neste celular' : 'Escolha o assunto e por onde chega'
            }
            chevron
            onPress={() => {
              router.push('/avisos')
            }}
          />
          <Row
            leading={<Tile icon={Binoculars} tint={color.warning} />}
            title="O que os vigias viram"
            detail="Cobrança repetida, tarifa e excesso"
            chevron
            onPress={() => {
              router.push('/vigias')
            }}
          />
          <Row
            leading={<Tile icon={Send} tint={chart[7]} />}
            title="Telegram"
            detail="Lançar e receber avisos pelo bot"
            chevron
            onPress={() => {
              router.push('/telegram')
            }}
          />
        </Group>
      </Section>

      <Section title="Lançamentos">
        <Group>
          <Row
            leading={<Tile icon={LayoutGrid} tint={chart[1]} />}
            title="Categorias"
            detail="Com as regras e as tags"
            chevron
            onPress={() => {
              router.push('/categorias')
            }}
          />
          <Row
            leading={<Tile icon={Landmark} tint={chart[3]} />}
            title="Compras do banco"
            detail="A compra já vem pronta para lançar"
            chevron
            onPress={() => {
              router.push('/compras-do-banco')
            }}
          />
        </Group>
      </Section>

      <Section
        title="Financin"
        footer="Quando ele não entende, o que você escreveu vai, sem CPF nem e-mail, para a Groq ou a Amazon. Nunca vão saldos, extratos ou nomes de conta."
      >
        <Group>
          <AiSwitch />
        </Group>
      </Section>

      <Section title="O aplicativo">
        <Group>
          <Row
            leading={<Tile icon={House} tint={chart[6]} />}
            title="Pôr o widget na tela inicial"
            titleLines={2}
            detail="Lançar e perguntar com um toque"
            onPress={() => {
              if (phone?.pinWidget() === true) return
              toast({
                tone: 'problem',
                text:
                  phone === null
                    ? 'Instale a versão mais nova do Fin4n para ter o widget.'
                    : 'Segure um espaço vazio da tela inicial, toque em Widgets e procure o Fin4n.',
              })
            }}
          />
          <SwitchRow
            inset
            leading={<Tile icon={Wallet} tint={color.income} />}
            title="Livre por dia no widget"
            detail={
              hidden
                ? 'Os valores estão escondidos, então ele também não mostra'
                : 'Aparece na tela inicial. Aumente o widget para ver o valor'
            }
            value={widgetValue && !hidden}
            disabled={hidden}
            onChange={setWidgetValue}
          />
          <SwitchRow
            inset
            leading={<Tile icon={Layers} tint={chart[5]} />}
            title="Efeito de vidro"
            detail={canBlur ? 'Desligue para poupar bateria' : 'Precisa do Android 12 ou mais novo'}
            value={canBlur && wanted}
            disabled={!canBlur}
            onChange={setWanted}
          />
          <Row
            leading={<Tile icon={Smartphone} tint={release === null ? color.sub : color.income} />}
            title={release === null ? `Versão ${env.version}` : 'Tem versão nova'}
            detail={release === null ? 'O que mudou' : 'Ver o que muda e atualizar'}
            chevron
            onPress={() => {
              router.push('/atualizar')
            }}
          />
        </Group>
      </Section>

      <View style={styles.leave}>
        {isDemo ? (
          <Button kind="quiet" title="Fechar a demonstração" onPress={endDemo} />
        ) : (
          <LeaveAccount kind="button" />
        )}
      </View>

      <Press
        style={styles.about}
        accessibilityRole="link"
        accessibilityLabel="Feito por Koraki"
        onPress={() => void openURL('https://korakitech.com')}
      >
        <Txt as="caption" tone="sub">
          Feito por
        </Txt>
        <KorakiLogo />
      </Press>
    </PushScreen>
  )
}

const styles = StyleSheet.create({
  first: { paddingHorizontal: space.gutter },
  lock: { gap: 14, padding: 16 },
  lockHead: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  text: { flex: 1, gap: 1 },
  leave: { gap: 14, marginTop: space.section, paddingHorizontal: space.gutter },
  about: {
    alignSelf: 'center',
    alignItems: 'center',
    gap: 8,
    marginTop: 28,
    padding: 14,
  },
})
