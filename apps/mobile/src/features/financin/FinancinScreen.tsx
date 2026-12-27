/**
 * O Financin: uma conversa só para lançar e perguntar. Quem lê a frase e faz a
 * conta é o aparelho; nada é gravado antes do toque em Lançar.
 */
import type { ChatLink } from '@financas/app-data/assistant/session/askPlans.ts'
import { PRIVACY_NOTE, SUGGESTIONS } from '@financas/app-data/financin/domain/texts.ts'
import type { ChatMessage } from '@financas/app-data/financin/session/financinContext.ts'
import { useFinancin } from '@financas/app-data/financin/session/useFinancin.ts'
import { useLedgerData } from '@financas/app-data/ledger/session/useLedger.ts'
import { PHRASE_MAX_LENGTH } from '@financas/core'
import { useLocalSearchParams, useRouter, type Href } from 'expo-router'
import { useEffect, useRef, useState } from 'react'
import {
  Keyboard,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
  type ScrollViewInstance,
} from 'react-native'
import Animated, {
  FadeInDown,
  LinearTransition,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { color, space, topShade, type } from '../../theme/tokens.ts'
import { Button } from '../../ui/blocks.tsx'
import { Chip, ChipRow } from '../../ui/Chip.tsx'
import { Face } from '../../ui/Face.tsx'
import { Glass, GlassScene } from '../../ui/Glass.tsx'
import { ArrowUp, ChevronDown } from '../../ui/icons.ts'
import { Press } from '../../ui/Press.tsx'
import { SheetLayer, SheetProvider, useSheet } from '../../ui/Sheet.tsx'
import { Txt } from '../../ui/Txt.tsx'
import { useKeyboard } from '../../ui/useKeyboard.ts'
import { screenHref } from '../panels/places.ts'
import { EntryCard, StartCard } from './EntryCard.tsx'

const TOP = 72
const COMPOSER = 56

export function FinancinScreen() {
  return (
    <SheetProvider>
      <Conversation />
    </SheetProvider>
  )
}

function Conversation() {
  const params = useLocalSearchParams<{ q?: string }>()
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const { isOpen } = useSheet()
  const { status } = useLedgerData()
  const { messages, busy, send, greet } = useFinancin()
  const list = useRef<ScrollViewInstance>(null)
  const [text, setText] = useState('')
  const keyboard = useKeyboard()

  // Veio com a pergunta pronta (um cartão do Início): responde direto, uma vez.
  const asked = useRef(false)
  const question = params.q ?? ''
  useEffect(() => {
    if (status !== 'ready') return
    if (question === '') {
      greet()
      return
    }
    if (asked.current) return
    asked.current = true
    send(question)
  }, [status, question, greet, send])

  const submit = (value: string) => {
    if (value.trim() === '' || busy) return
    send(value)
    setText('')
  }
  const alone = !messages.some((m) => m.from === 'user')
  // Chegou a abertura com os números do mês: a apresentação sairia como um segundo "oi".
  const shown = messages[1]?.from === 'financin' ? messages.slice(1) : messages
  const rest = Math.max(insets.bottom + 6, 14)
  const lift = useAnimatedStyle(() => ({ transform: [{ translateY: -keyboard.offset.get() }] }))
  const room = keyboard.height > 0 ? keyboard.height + 8 : rest

  return (
    <GlassScene
      content={
        <ScrollView
          ref={list}
          style={styles.scroll}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          importantForAccessibility={isOpen ? 'no-hide-descendants' : 'auto'}
          contentContainerStyle={{
            flexGrow: 1,
            justifyContent: 'flex-end',
            gap: 10,
            paddingHorizontal: space.gutter,
            paddingTop: insets.top + TOP,
            paddingBottom: room + COMPOSER + (alone ? 72 : 16),
          }}
          onContentSizeChange={() => {
            list.current?.scrollToEnd({ animated: true })
          }}
        >
          {shown.map((m) => (
            <Bubble key={m.id} message={m} />
          ))}
          {busy && <Thinking />}
        </ScrollView>
      }
    >
      <View
        pointerEvents="none"
        style={[
          styles.edge,
          {
            height: insets.top + TOP,
            backgroundImage: topShade(insets.top + 46, insets.top + TOP),
          },
        ]}
      />
      <View pointerEvents="box-none" style={[styles.bar, { top: insets.top + 8 }]}>
        <Txt as="headline" align="center" accessibilityRole="header">
          Financin
        </Txt>
        <Glass radius={24} style={styles.close}>
          <Press
            style={styles.center}
            accessibilityLabel="Fechar a conversa"
            onPress={() => {
              Keyboard.dismiss()
              if (router.canGoBack()) router.back()
              else router.replace('/')
            }}
          >
            <ChevronDown size={24} color={color.ink} />
          </Press>
        </Glass>
      </View>

      <Animated.View
        pointerEvents="box-none"
        importantForAccessibility={isOpen ? 'no-hide-descendants' : 'auto'}
        style={[styles.bottom, { bottom: keyboard.height > 0 ? 8 : rest }, lift]}
      >
        {alone && (
          <ChipRow>
            {SUGGESTIONS.map((s) => (
              <Chip
                key={s}
                title={s}
                onPress={() => {
                  submit(s)
                }}
              />
            ))}
          </ChipRow>
        )}
        <Glass radius={COMPOSER / 2} style={styles.composer} contentStyle={styles.composerRow}>
          <TextInput
            value={text}
            onChangeText={setText}
            autoFocus={question === ''}
            placeholder="almoço 32, ou uma pergunta"
            placeholderTextColor={color.sub}
            selectionColor={color.link}
            cursorColor={color.link}
            accessibilityLabel="Mensagem para o Financin"
            accessibilityHint={PRIVACY_NOTE}
            maxLength={PHRASE_MAX_LENGTH}
            maxFontSizeMultiplier={1.35}
            returnKeyType="send"
            submitBehavior="submit"
            onSubmitEditing={() => {
              submit(text)
            }}
            style={styles.input}
          />
          <Press
            feedback
            disabled={busy || text.trim() === ''}
            accessibilityLabel="Enviar"
            accessibilityState={{ disabled: busy || text.trim() === '' }}
            onPress={() => {
              submit(text)
            }}
            style={styles.sendArea}
          >
            <View style={[styles.send, text.trim() !== '' && !busy && styles.sendOn]}>
              <ArrowUp
                size={20}
                strokeWidth={2.6}
                color={text.trim() !== '' && !busy ? color.onInk : color.sub}
              />
            </View>
          </Press>
        </Glass>
      </Animated.View>
      <SheetLayer />
    </GlassScene>
  )
}

const arrive = FadeInDown.springify().damping(26).stiffness(300)

function hrefOf(link: ChatLink): Href {
  switch (link.to) {
    case 'plan':
      return `/plano/${link.planId}`
    case 'screen':
      return screenHref(link.id)
    case 'new_plan':
      return { pathname: '/plano/novo', params: { frase: link.phrase } }
    case 'buy':
      return {
        pathname: '/comprar',
        params: {
          valor: String(link.cents),
          nome: link.item,
          ...(link.installments !== null && { parcelas: String(link.installments) }),
          ...(link.accountId !== null && { conta: link.accountId }),
        },
      }
  }
}

function Bubble({ message }: { message: ChatMessage }) {
  const { busy, pick } = useFinancin()
  const router = useRouter()
  if (message.from === 'user') {
    return (
      <Animated.View entering={arrive} style={styles.mine}>
        <Txt tone="onInk" accessibilityLabel={`Você: ${message.text}`}>
          {message.text}
        </Txt>
      </Animated.View>
    )
  }
  return (
    <Animated.View entering={arrive} layout={LinearTransition} style={styles.theirs}>
      <Face size={30} />
      <View style={styles.side}>
        {message.kind === 'entry' ? (
          <EntryCard message={message} />
        ) : message.start !== undefined ? (
          <StartCard message={message} start={message.start} />
        ) : (
          <>
            <View style={styles.bubble} accessibilityLiveRegion="polite">
              <Txt>{message.text}</Txt>
              {message.note !== null && (
                <Txt as="footnote" tone="sub">
                  {message.note}
                </Txt>
              )}
            </View>
            {(message.links ?? []).map((link) => (
              <Button
                key={link.label}
                title={link.label}
                kind="quiet"
                onPress={() => {
                  Keyboard.dismiss()
                  router.push(hrefOf(link))
                }}
              />
            ))}
            {message.actions.length > 0 && (
              <View style={styles.actions}>
                {message.actions.map((action, index) => (
                  <Chip
                    key={action.label}
                    title={action.label}
                    onPress={() => {
                      if (!busy) pick(message.id, index)
                    }}
                  />
                ))}
              </View>
            )}
          </>
        )}
      </View>
    </Animated.View>
  )
}

function Thinking() {
  return (
    <Animated.View
      entering={arrive}
      style={styles.theirs}
      accessible
      accessibilityLabel="Pensando"
      accessibilityLiveRegion="polite"
    >
      <Face size={30} />
      <View style={[styles.bubble, styles.dots]}>
        {[0, 1, 2].map((i) => (
          <Dot key={i} delay={i * 140} />
        ))}
      </View>
    </Animated.View>
  )
}

function Dot({ delay }: { delay: number }) {
  const on = useSharedValue(0.35)
  useEffect(() => {
    on.set(
      withDelay(
        delay,
        withRepeat(
          withSequence(withTiming(1, { duration: 320 }), withTiming(0.35, { duration: 320 })),
          -1,
        ),
      ),
    )
  }, [on, delay])
  const style = useAnimatedStyle(() => ({ opacity: on.get() }))
  return <Animated.View style={[styles.dot, style]} />
}

const styles = StyleSheet.create({
  scroll: { flex: 1, backgroundColor: color.bg },
  edge: { position: 'absolute', top: 0, left: 0, right: 0, backgroundRepeat: 'no-repeat' },
  bar: {
    position: 'absolute',
    left: space.gutter,
    right: space.gutter,
    height: 48,
    justifyContent: 'center',
  },
  close: { position: 'absolute', left: 0, width: 48, height: 48 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  bottom: { position: 'absolute', left: 0, right: 0, gap: 10 },
  composer: { height: COMPOSER, marginHorizontal: space.gutter },
  composerRow: { flex: 1, flexDirection: 'row', alignItems: 'center' },
  input: {
    ...type.body,
    flex: 1,
    height: COMPOSER,
    paddingLeft: 20,
    paddingVertical: 0,
    color: color.ink,
  },
  sendArea: { width: COMPOSER, height: COMPOSER, alignItems: 'center', justifyContent: 'center' },
  send: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.1)',
  },
  sendOn: { backgroundColor: color.ink },
  mine: {
    alignSelf: 'flex-end',
    maxWidth: '84%',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 22,
    borderBottomRightRadius: 8,
    backgroundColor: color.ink,
  },
  theirs: { flexDirection: 'row', alignItems: 'flex-end', gap: 8, paddingRight: 24 },
  side: { flex: 1, gap: 8, alignItems: 'flex-start' },
  bubble: {
    paddingHorizontal: 16,
    paddingVertical: 11,
    gap: 6,
    borderRadius: 22,
    borderBottomLeftRadius: 8,
    backgroundColor: color.card,
  },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  dots: { flexDirection: 'row', alignItems: 'center', height: 46 },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: color.sub },
})
