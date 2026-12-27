/** Vínculo com o bot do Telegram (ADR 0018), áudio e horário de silêncio. */
import type { TelegramLinkStatus } from '@financas/app-data/ledger/domain/types.ts'
import { LEDGER_ERROR_MESSAGES } from '@financas/app-data/ledger/domain/errors.ts'
import { useLedgerGateway } from '@financas/app-data/ledger/session/useLedger.ts'
import { useLoad } from '@financas/app-data/lib/useLoad.ts'
import { openURL } from 'expo-linking'
import { useCallback, useEffect, useRef, useState } from 'react'
import { AppState, Share, StyleSheet, View } from 'react-native'

import { env } from '../../lib/env.ts'
import { chart, color } from '../../theme/tokens.ts'
import { Button, Card, Group, LinkButton, Row, Section, Tile } from '../../ui/blocks.tsx'
import { Field } from '../../ui/Field.tsx'
import { CircleCheck, Mic, Moon, Unplug } from '../../ui/icons.ts'
import { PushScreen } from '../../ui/PushScreen.tsx'
import { useSheet, useUnsaved } from '../../ui/Sheet.tsx'
import { ScreenSkeleton } from '../../ui/Skeleton.tsx'
import { Txt } from '../../ui/Txt.tsx'
import { useAction } from '../../ui/useAction.ts'
import { momentText } from '../ledger/days.ts'
import { Failure } from '../session/Failure.tsx'
import { ConsentSwitch } from '../settings/AiSwitch.tsx'
import { clockText, isClock } from './clock.ts'

type Linked = Extract<TelegramLinkStatus, { state: 'linked' }>

export function TelegramScreen() {
  const gateway = useLedgerGateway()
  const load = useCallback(() => gateway.getTelegramLink(), [gateway])
  const { result, reload } = useLoad('telegram', load)
  // Voltou do Telegram: pode ter vinculado lá.
  useEffect(() => {
    const listener = AppState.addEventListener('change', (state) => {
      if (state === 'active') reload()
    })
    return () => {
      listener.remove()
    }
  }, [reload])
  return (
    <PushScreen title="Telegram">
      {result === null && <ScreenSkeleton />}
      {result?.ok === false && <Failure error={result.error} onRetry={reload} />}
      {result?.ok === true &&
        (result.value.state === 'linked' ? (
          <LinkedChat link={result.value} onChanged={reload} />
        ) : (
          <NewLink onCheck={reload} />
        ))}
    </PushScreen>
  )
}

/** O link vale 10 minutos e uma vez só. Ele existe só aqui, na memória da tela. */
function NewLink({ onCheck }: { onCheck: () => void }) {
  const gateway = useLedgerGateway()
  const [token, setToken] = useState<string | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [working, setWorking] = useState(false)
  const busy = useRef(false)
  const bot = env.telegramBot

  const link = async () => {
    if (busy.current) return
    busy.current = true
    setWorking(true)
    setProblem(null)
    const made = await gateway.createTelegramLinkToken()
    busy.current = false
    setWorking(false)
    if (!made.ok) {
      setProblem(LEDGER_ERROR_MESSAGES[made.error])
      return
    }
    setToken(made.value)
    if (bot !== null) {
      openURL(`https://t.me/${bot}?start=${made.value}`).catch(() => {
        setProblem('Não achei o Telegram neste celular. Instale e tente de novo.')
      })
    }
  }

  return (
    <Section first>
      <Card style={styles.card}>
        <Txt as="statement">Lance e pergunte pelo Telegram</Txt>
        <Txt as="subhead" tone="sub">
          Mande “almoço 32 inter” ao bot e pronto. Ele também responde o saldo e o mês, e avisa o
          que os vigias viram.
        </Txt>
        {problem !== null && <Txt tone="expenseText">{problem}</Txt>}
        {token !== null &&
          (bot === null ? (
            <>
              <Txt>No Telegram, abra a conversa com o bot do Fin4n e mande esta mensagem:</Txt>
              <Txt as="bodyMedium" selectable>
                /start {token}
              </Txt>
            </>
          ) : (
            <Txt>No Telegram, toque em Iniciar e volte aqui. O link vale por 10 minutos.</Txt>
          ))}
        {token !== null && bot === null && (
          <Button
            title="Mandar pelo Telegram"
            onPress={() => void Share.share({ message: `/start ${token}` }).catch(() => undefined)}
          />
        )}
        {token === null ? (
          <Button
            title={working ? 'Preparando…' : 'Vincular o Telegram'}
            disabled={working}
            onPress={() => void link()}
          />
        ) : (
          <>
            <Button
              kind={bot === null ? 'quiet' : 'primary'}
              title="Já vinculei"
              onPress={onCheck}
            />
            <LinkButton
              title={working ? 'Preparando…' : 'O link venceu? Gerar outro'}
              onPress={() => void link()}
            />
          </>
        )}
      </Card>
    </Section>
  )
}

function LinkedChat({ link, onChanged }: { link: Linked; onChanged: () => void }) {
  const sheet = useSheet()
  const silent = link.quietStart !== link.quietEnd
  return (
    <>
      <Section first>
        <Group>
          <Row
            leading={<Tile icon={CircleCheck} tint={color.income} />}
            title="Vinculado"
            detail={`Desde ${momentText(link.linkedAt)}. Mande /ajuda ao bot para ver o que ele faz.`}
            detailLines={3}
          />
          <Row
            leading={<Tile icon={Moon} tint={chart[5]} />}
            title="Horário de silêncio"
            detail={silent ? `Das ${link.quietStart} às ${link.quietEnd}` : 'Desligado'}
            chevron
            onPress={() => {
              sheet.open({
                title: 'Horário de silêncio',
                body: <QuietHours link={link} onSaved={onChanged} />,
              })
            }}
          />
        </Group>
      </Section>
      <Section
        title="Áudio"
        footer="O áudio vai inteiro para a Groq transcrever: a sua voz e tudo o que der para ouvir. Volta só o texto, para você conferir. O app não guarda o áudio. Até 30 segundos cada, 300 por dia."
      >
        <Group>
          <ConsentSwitch
            kind="voice_transcription"
            icon={Mic}
            title="Lançar por áudio"
            detail="Diga só o gasto, longe de outras vozes"
          />
        </Group>
      </Section>
      <Section>
        <Group>
          <Row
            leading={<Tile icon={Unplug} tint={color.expense} />}
            title="Desvincular"
            detail="O bot para de lançar e de responder"
            chevron
            onPress={() => {
              sheet.open({ title: 'Desvincular', body: <Unlink onDone={onChanged} /> })
            }}
          />
        </Group>
      </Section>
    </>
  )
}

function QuietHours({ link, onSaved }: { link: Linked; onSaved: () => void }) {
  const gateway = useLedgerGateway()
  const { close } = useSheet()
  const { run, saving } = useAction()
  const [from, setFrom] = useState(link.quietStart)
  const [until, setUntil] = useState(link.quietEnd)
  const [tried, setTried] = useState(false)
  useUnsaved([from, until])
  const problem = (text: string) =>
    tried && !isClock(text) ? 'Use hora e minuto, como 22:00.' : undefined
  const save = (start: string, end: string, text: string) =>
    void run(() => gateway.setTelegramQuietHours(start, end), text).then((done) => {
      if (!done) return
      onSaved()
      close()
    })
  return (
    <View style={styles.form}>
      <Txt as="subhead" tone="sub">
        Nesse horário, os avisos dos vigias esperam e chegam juntos quando ele acaba.
      </Txt>
      <View style={styles.pair}>
        <View style={styles.half}>
          <Field
            label="Das"
            value={from}
            inputMode="numeric"
            placeholder="22:00"
            error={problem(from)}
            onChangeText={(text) => {
              setFrom(clockText(text))
            }}
          />
        </View>
        <View style={styles.half}>
          <Field
            label="Até"
            value={until}
            inputMode="numeric"
            placeholder="07:00"
            error={problem(until)}
            onChangeText={(text) => {
              setUntil(clockText(text))
            }}
          />
        </View>
      </View>
      <Button
        title={saving ? 'Salvando…' : 'Salvar'}
        disabled={saving}
        onPress={() => {
          setTried(true)
          if (isClock(from) && isClock(until))
            save(
              from,
              until,
              from === until ? 'Silêncio desligado.' : `Silêncio das ${from} às ${until}.`,
            )
        }}
      />
      {link.quietStart !== link.quietEnd && (
        <LinkButton
          title="Desligar o silêncio"
          onPress={() => {
            // Início igual ao fim é como o servidor entende "sem silêncio".
            save('00:00', '00:00', 'Silêncio desligado.')
          }}
        />
      )}
    </View>
  )
}

function Unlink({ onDone }: { onDone: () => void }) {
  const gateway = useLedgerGateway()
  const { close } = useSheet()
  const { run, saving } = useAction()
  return (
    <View style={styles.form}>
      <Txt>O bot para de lançar e de responder até você vincular de novo.</Txt>
      <Button
        kind="danger"
        title={saving ? 'Desvinculando…' : 'Desvincular o Telegram'}
        disabled={saving}
        onPress={() =>
          void run(() => gateway.unlinkTelegram(), 'Telegram desvinculado.').then((done) => {
            if (!done) return
            onDone()
            close()
          })
        }
      />
    </View>
  )
}

const styles = StyleSheet.create({
  card: { gap: 14, paddingTop: 20 },
  form: { gap: 16 },
  pair: { flexDirection: 'row', gap: 12 },
  half: { flex: 1 },
})
