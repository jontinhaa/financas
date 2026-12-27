/** Versão nova: o que mudou, baixar com progresso e instalar. E as novidades, depois. */
import { useRouter } from 'expo-router'
import { useEffect, useReducer } from 'react'
import { AppState, BackHandler, ScrollView, StyleSheet, View } from 'react-native'
import Animated, {
  FadeIn,
  useAnimatedStyle,
  useReducedMotion,
  withTiming,
} from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { env } from '../../lib/env.ts'
import { phone } from '../../lib/phone.ts'
import { chart, color, motion, space } from '../../theme/tokens.ts'
import { Button, Card, Group, LinkButton, Row, Section, Tile } from '../../ui/blocks.tsx'
import { haptic } from '../../ui/haptics.ts'
import { Check, CircleCheck, Sparkles } from '../../ui/icons.ts'
import { PushScreen } from '../../ui/PushScreen.tsx'
import { Txt } from '../../ui/Txt.tsx'
import { Wordmark } from '../../ui/Wordmark.tsx'
import { useReleases, useSessionMode } from '../session/SessionRoot.tsx'
import { useSyncStatus } from '../sync/LedgerDoor.tsx'
import { NEWS } from './news.ts'
import { checkUpdate, download, justUpdated, useUpdate } from './updates.ts'

/** Confere ao abrir e ao voltar para o app; abre a tela na primeira vez que acha. */
export function UpdateSync() {
  const router = useRouter()
  const { isDemo } = useSessionMode()
  const releases = useReleases()
  useEffect(() => {
    if (isDemo) return
    if (justUpdated()) router.push('/novidades')
    const check = () => {
      void checkUpdate(releases).then((first) => {
        if (first) router.push('/atualizar')
      })
    }
    check()
    const listener = AppState.addEventListener('change', (state) => {
      if (state === 'active') check()
    })
    return () => {
      listener.remove()
    }
  }, [isDemo, releases, router])
  return null
}

/** No Início enquanto a versão nova não é instalada. */
export function UpdateCard() {
  const router = useRouter()
  const { release, step } = useUpdate()
  if (release === null) return null
  return (
    <Section>
      <Animated.View entering={FadeIn.duration(motion.quick)}>
        <Group>
          <Row
            leading={<Tile icon={Sparkles} tint={chart[5]} />}
            title="O Fin4n tem versão nova"
            detail={
              step === 'ready'
                ? 'Baixada, falta instalar'
                : 'Toque para ver o que mudou e atualizar'
            }
            chevron
            onPress={() => {
              router.push('/atualizar')
            }}
          />
        </Group>
      </Animated.View>
    </Section>
  )
}

function Notes({ notes }: { notes: readonly string[] }) {
  return (
    <Section title="O que mudou">
      <Card style={styles.notes}>
        {notes.map((note) => (
          <View key={note} style={styles.note} accessible>
            <Check size={18} color={color.income} style={styles.tick} />
            <Txt style={styles.flex}>{note}</Txt>
          </View>
        ))}
      </Card>
    </Section>
  )
}

function Bar({ share }: { share: number }) {
  const reduced = useReducedMotion()
  const fill = useAnimatedStyle(() => ({
    width: withTiming(`${String(Math.round(share * 100))}%`, { duration: reduced ? 0 : 200 }),
  }))
  return (
    <View
      style={styles.track}
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel="Baixando"
      accessibilityValue={{ min: 0, max: 100, now: Math.round(share * 100) }}
    >
      <Animated.View style={[styles.fill, fill]} />
    </View>
  )
}

const megabytes = (bytes: number) => `${String(Math.max(1, Math.round(bytes / 1_048_576)))} MB`

function Steps({ onLater }: { onLater: (() => void) | null }) {
  const { release, step, progress, uri } = useUpdate()
  const releases = useReleases()
  // Voltou dos ajustes do Android com a instalação liberada: o botão muda.
  const [, redraw] = useReducer((n: number) => n + 1, 0)
  useEffect(() => {
    const listener = AppState.addEventListener('change', (state) => {
      if (state === 'active') redraw()
    })
    return () => {
      listener.remove()
    }
  }, [])
  if (release === null) return null

  const install = (file: string) => {
    haptic.tap()
    if (phone?.canInstall() === false) phone.openInstallSettings()
    else phone?.install(file)
  }
  const blocked = step === 'ready' && phone?.canInstall() === false
  return (
    <View style={styles.steps}>
      {step === 'downloading' ? (
        <>
          <Bar share={progress} />
          <Txt as="footnote" tone="sub" align="center">
            Baixando, {String(Math.round(progress * 100))}%. Pode usar o app enquanto isso.
          </Txt>
        </>
      ) : (
        <Button
          title={
            step === 'ready'
              ? blocked
                ? 'Liberar a instalação'
                : 'Instalar'
              : `Baixar, ${megabytes(release.sizeBytes)}`
          }
          onPress={() => {
            if (uri !== null) {
              install(uri)
              return
            }
            void download(releases).then((file) => {
              if (file === null) haptic.reject()
              else haptic.done()
            })
          }}
        />
      )}
      {step === 'full' && (
        <Txt as="footnote" tone="expenseText" align="center" accessibilityLiveRegion="polite">
          Falta espaço no celular. Libere uns {megabytes(release.sizeBytes * 2)} e tente de novo.
        </Txt>
      )}
      {step === 'failed' && (
        <Txt as="footnote" tone="expenseText" align="center" accessibilityLiveRegion="polite">
          Não consegui baixar inteiro. Confira a internet e tente de novo.
        </Txt>
      )}
      {step === 'ready' && (
        <Txt as="footnote" tone="sub" align="center">
          {blocked
            ? 'Só na primeira vez: o Android pede para liberar instalações pelo Fin4n. Ligue e volte aqui.'
            : 'O Android vai pedir a sua confirmação. Seus dados e a sua conta continuam.'}
        </Txt>
      )}
      {onLater !== null && step !== 'downloading' && (
        <LinkButton title="Depois" onPress={onLater} />
      )}
    </View>
  )
}

export function UpdateScreen() {
  const router = useRouter()
  const { release } = useUpdate()
  const leave = () => {
    if (router.canGoBack()) router.back()
    else router.replace('/')
  }
  return (
    <PushScreen title="Atualização">
      {release === null ? (
        <UpToDate />
      ) : (
        <>
          <Head title="Tem versão nova" detail={`Versão ${release.version}`} />
          <Steps onLater={leave} />
          <Notes notes={release.notes} />
        </>
      )}
    </PushScreen>
  )
}

function Head({ title, detail }: { title: string; detail: string }) {
  return (
    <View style={styles.head}>
      <Wordmark height={40} />
      <Txt as="title" align="center" accessibilityRole="header">
        {title}
      </Txt>
      <Txt tone="sub" align="center">
        {detail}
      </Txt>
    </View>
  )
}

function UpToDate() {
  return (
    <>
      <View style={styles.head}>
        <CircleCheck size={40} color={color.income} strokeWidth={1.6} />
        <Txt as="title" align="center">
          O Fin4n está em dia
        </Txt>
        <Txt tone="sub" align="center">
          Versão {env.version}. Quando sair outra, eu aviso no Início.
        </Txt>
      </View>
      <Notes notes={NEWS} />
    </>
  )
}

/** Depois de atualizar, uma vez só; e sempre pela versão, nos Ajustes. */
export function NewsScreen() {
  const router = useRouter()
  return (
    <PushScreen title="Novidades">
      <Head title="Atualizado" detail={`Você está na versão ${env.version}`} />
      <Notes notes={NEWS} />
      <View style={styles.steps}>
        <Button
          title="Continuar"
          onPress={() => {
            if (router.canGoBack()) router.back()
            else router.replace('/')
          }}
        />
      </View>
    </PushScreen>
  )
}

/**
 * A versão instalada não conversa mais com o servidor: cobre o app até atualizar.
 * Por baixo, o que estava esperando internet continua subindo.
 */
export function RequiredUpdate() {
  const { release } = useUpdate()
  const { pending } = useSyncStatus()
  const insets = useSafeAreaInsets()
  const required = release?.required === true
  useEffect(() => {
    if (!required) return
    const back = BackHandler.addEventListener('hardwareBackPress', () => true)
    return () => {
      back.remove()
    }
  }, [required])
  if (!required) return null
  return (
    <View accessibilityViewIsModal style={[StyleSheet.absoluteFill, styles.cover]}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingTop: insets.top + 24, paddingBottom: insets.bottom + 24 }}
      >
        <Head
          title="É preciso atualizar"
          detail="Esta versão não funciona mais com o servidor. Leva um minuto e nada se perde."
        />
        <Steps onLater={null} />
        <Notes notes={release.notes.slice(0, 4)} />
        {pending.length > 0 && (
          <Txt as="footnote" tone="sub" align="center" style={styles.pending}>
            {pending.length === 1
              ? 'Um lançamento ainda não subiu. Ele fica guardado e sobe depois.'
              : `${String(pending.length)} lançamentos ainda não subiram. Eles ficam guardados e sobem depois.`}
          </Txt>
        )}
      </ScrollView>
    </View>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  head: { alignItems: 'center', gap: 12, paddingHorizontal: space.gutter + 12, paddingTop: 12 },
  steps: { gap: 12, marginTop: 24, paddingHorizontal: space.gutter },
  notes: { gap: 14 },
  note: { flexDirection: 'row', gap: 12 },
  tick: { marginTop: 3 },
  track: { height: 8, borderRadius: 4, overflow: 'hidden', backgroundColor: color.trace },
  fill: { height: 8, borderRadius: 4, backgroundColor: color.income },
  cover: { backgroundColor: color.bg },
  pending: { marginTop: 16, paddingHorizontal: space.gutter },
})
