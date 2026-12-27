/** Segurança: senha, 2FA, códigos de recuperação, sessões e o que já aconteceu na conta. */
import type { SecurityEvent } from '@financas/app-data/auth/data/authGateway.ts'
import { useAuth } from '@financas/app-data/auth/session/useAuth.ts'
import { formatDate, SECURITY_EVENT_LABELS } from '@financas/app-data/settings/format.ts'
import { useCallback, useEffect, useRef, useState } from 'react'
import { StyleSheet, View } from 'react-native'

import { chart, color } from '../../theme/tokens.ts'
import { Button, Card, Group, LinkButton, Row, Section, Tile } from '../../ui/blocks.tsx'
import { KeyRound, ListChecks, ShieldCheck } from '../../ui/icons.ts'
import { PushScreen } from '../../ui/PushScreen.tsx'
import { useSheet } from '../../ui/Sheet.tsx'
import { Skeleton } from '../../ui/Skeleton.tsx'
import { useToast } from '../../ui/Toast.tsx'
import { Txt } from '../../ui/Txt.tsx'
import { returnAfterCodes } from '../auth/afterCodes.ts'
import { newCodesProblem } from '../auth/codesText.ts'
import { FormError } from '../auth/FormError.tsx'
import { NewPasswordForm } from '../auth/NewPasswordForm.tsx'
import { momentText } from '../ledger/days.ts'
import { useSessionMode } from '../session/SessionRoot.tsx'
import { LeaveAccount } from '../sync/LeaveAccount.tsx'

export function SecurityScreen() {
  return (
    <PushScreen title="Segurança">
      <Protection />
      <Sessions />
      <Events />
    </PushScreen>
  )
}

/** Daqui para baixo, vale gerar outros antes de precisar. */
const FEW_CODES = 3

function codesLeft(left: number | null): string {
  if (left === null) return 'Conferindo…'
  if (left === 0) return 'Nenhum vale mais. Gere novos.'
  const count = left === 1 ? 'Só 1 de 10 ainda vale' : `${String(left)} de 10 ainda valem`
  return left <= FEW_CODES ? `${count}. Gere novos.` : count
}

function Protection() {
  const { session } = useAuth()
  const { isDemo } = useSessionMode()
  const sheet = useSheet()
  const toast = useToast()
  const factor = session?.verifiedFactors[0]
  const left = session?.recoveryCodesRemaining ?? null
  const few = left !== null && left <= FEW_CODES
  const real = (open: () => void) => () => {
    if (isDemo) toast({ tone: 'problem', text: 'A demonstração não tem senha nem 2FA.' })
    else open()
  }
  return (
    <Section first>
      <Group>
        <Row
          leading={<Tile icon={ShieldCheck} tint={color.income} />}
          title="2FA no app autenticador"
          detail={
            factor === undefined
              ? 'Não está ativo'
              : `Ativo desde ${formatDate(factor.createdAt)}. Sem ele, os seus dados não abrem.`
          }
          detailLines={2}
        />
        <Row
          leading={<Tile icon={ListChecks} tint={few ? color.warning : chart[0]} />}
          title="Códigos de recuperação"
          detail={codesLeft(left)}
          detailLines={2}
          chevron
          onPress={real(() => {
            sheet.open({ title: 'Códigos de recuperação', body: <NewCodes left={left} /> })
          })}
        />
        <Row
          leading={<Tile icon={KeyRound} tint={chart[3]} />}
          title="Trocar a senha"
          detail="Um aviso vai para o seu e-mail"
          chevron
          onPress={real(() => {
            sheet.open({ title: 'Trocar a senha', body: <ChangePassword /> })
          })}
        />
      </Group>
    </Section>
  )
}

function ChangePassword() {
  const { gateway } = useAuth()
  const { close } = useSheet()
  const toast = useToast()
  return (
    <View style={styles.form}>
      <Txt as="subhead" tone="sub">
        Se faz mais de 24 horas que você entrou neste celular, saia e entre de novo antes: por
        segurança, a troca pode ser recusada.
      </Txt>
      <NewPasswordForm
        submitLabel="Trocar a senha"
        onSubmit={async (password) => {
          const result = await gateway.updatePassword(password)
          if (result.ok) {
            close()
            toast({ text: 'Senha trocada. Mandamos um aviso para o seu e-mail.' })
          }
          return result
        }}
      />
    </View>
  )
}

function NewCodes({ left }: { left: number | null }) {
  const { gateway, showRecoveryCodes } = useAuth()
  const [problem, setProblem] = useState<string | null>(null)
  const [working, setWorking] = useState(false)
  const busy = useRef(false)
  const generate = async () => {
    if (busy.current) return
    busy.current = true
    setWorking(true)
    setProblem(null)
    const result = await gateway.regenerateRecoveryCodes()
    busy.current = false
    setWorking(false)
    // A tela dos códigos abre por cima de tudo e volta para cá.
    if (result.ok) {
      returnAfterCodes('/seguranca')
      showRecoveryCodes(result.value)
    } else setProblem(newCodesProblem(result.error))
  }
  return (
    <View style={styles.form}>
      <FormError text={problem} />
      <Txt>
        {`Se perder o celular, um deles deixa você entrar.${left === null ? '' : ` Você tem ${String(left)} de 10.`}`}
      </Txt>
      <Txt tone="sub">
        Gerar novos invalida os antigos. Eles aparecem uma vez só, então tenha onde guardar.
      </Txt>
      <Button
        title={working ? 'Gerando…' : 'Gerar novos códigos'}
        disabled={working}
        onPress={() => void generate()}
      />
    </View>
  )
}

function Sessions() {
  const { isDemo } = useSessionMode()
  return (
    <Section
      title="Outros aparelhos"
      detail="Esqueceu a conta aberta em outro lugar? Saia de todos de uma vez, inclusive deste."
    >
      {isDemo ? (
        <>
          <Button
            kind="quiet"
            title="Sair de todos os aparelhos"
            disabled
            onPress={() => undefined}
          />
          <Txt as="footnote" tone="sub" align="center" style={styles.why}>
            Desligado na demonstração, que não tem conta aberta em lugar nenhum.
          </Txt>
        </>
      ) : (
        <LeaveAccount kind="button" title="Sair de todos os aparelhos" everywhere />
      )}
    </Section>
  )
}

/** O bastante para reconhecer o que fez; o resto, no toque. */
const RECENT_EVENTS = 5

function Events() {
  const { gateway } = useAuth()
  const [events, setEvents] = useState<SecurityEvent[] | 'error' | null>(null)
  const [all, setAll] = useState(false)
  const here = useRef(true)
  const load = useCallback(() => {
    void gateway.listSecurityEvents().then((result) => {
      if (here.current) setEvents(result.ok ? result.value : 'error')
    })
  }, [gateway])
  useEffect(() => {
    here.current = true
    load()
    return () => {
      here.current = false
    }
  }, [load])
  return (
    <Section title="O que aconteceu na conta">
      {events === null ? (
        <View accessible accessibilityRole="progressbar" accessibilityLabel="Carregando">
          <Skeleton height={192} round={26} />
        </View>
      ) : events === 'error' ? (
        <Card style={styles.form}>
          <Txt accessibilityLiveRegion="polite">Não deu para carregar agora.</Txt>
          <Button
            kind="quiet"
            title="Tentar de novo"
            onPress={() => {
              setEvents(null)
              load()
            }}
          />
        </Card>
      ) : events.length === 0 ? (
        <Card>
          <Txt as="subhead" tone="sub">
            Nada até agora. Código usado, dados exportados e app conectado aparecem aqui.
          </Txt>
        </Card>
      ) : (
        <>
          <Group inset={16}>
            {(all ? events : events.slice(0, RECENT_EVENTS)).map((event) => (
              <Row
                key={event.id}
                title={SECURITY_EVENT_LABELS[event.event] ?? 'Outra mudança na conta'}
                titleLines={2}
                detail={momentText(event.createdAt)}
              />
            ))}
          </Group>
          {!all && events.length > RECENT_EVENTS && (
            <LinkButton
              title={`Ver os ${String(events.length)}`}
              onPress={() => {
                setAll(true)
              }}
            />
          )}
        </>
      )}
    </Section>
  )
}

const styles = StyleSheet.create({ form: { gap: 16 }, why: { marginTop: 10 } })
