/** "Quero um carro": uma frase, uma pergunta por vez, e a resposta aparece enquanto se conta. */
import { usePlans } from '@financas/app-data/plans/session/usePlans.ts'
import type { PlansData } from '@financas/app-data/plans/session/loadPlans.ts'
import { formatBRL } from '@financas/app-data/lib/format.ts'
import {
  answerPlan,
  draftQuestions,
  evaluatePlans,
  parsePlanPhrase,
  planFromDraft,
  toLocalDate,
  type PlanDraft,
  type PlanInput,
  type PlanQuestion,
  type PlanQuestionId,
} from '@financas/core'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useMemo, useState } from 'react'
import { StyleSheet, useWindowDimensions, View } from 'react-native'
import Animated, { FadeIn, FadeInRight, LinearTransition } from 'react-native-reanimated'

import { motion, space } from '../../theme/tokens.ts'
import { Button, Card, LinkButton } from '../../ui/blocks.tsx'
import { Chip, ChipRow } from '../../ui/Chip.tsx'
import { Field } from '../../ui/Field.tsx'
import { haptic } from '../../ui/haptics.ts'
import { PushScreen } from '../../ui/PushScreen.tsx'
import { Skeleton } from '../../ui/Skeleton.tsx'
import { StrokeArt } from '../../ui/StrokeArt.tsx'
import { useToast } from '../../ui/Toast.tsx'
import { Txt } from '../../ui/Txt.tsx'
import { Failure } from '../session/Failure.tsx'
import { AnswerField, NOT_READ } from './PlanForms.tsx'
import { planArt } from './planLook.ts'
import { usePlanText, verdictText } from './planText.ts'
import { usePlanActions } from './usePlanActions.ts'

const IDEAS = ['Quero um carro', 'Quero viajar em julho', 'Quero um celular novo', 'Quero uma moto']

export function NewPlanScreen() {
  const { frase } = useLocalSearchParams<{ frase?: string }>()
  const { result, reload } = usePlans()
  return (
    <PushScreen title="Novo plano">
      <View style={styles.page}>
        {result === null && <Skeleton height={300} round={26} />}
        {result?.ok === false && <Failure error={result.error} onRetry={reload} />}
        {result?.ok === true && <Builder plans={result.value} phrase={frase ?? ''} />}
      </View>
    </PushScreen>
  )
}

const readPhrase = (text: string): PlanDraft | null => {
  const today = toLocalDate(new Date())
  return parsePlanPhrase(text, today) ?? parsePlanPhrase(`quero ${text}`, today)
}

const draftOf = (plan: PlanInput, replaces: boolean): PlanDraft => ({
  title: plan.title,
  kind: plan.kind,
  priceCents: plan.price?.cents ?? null,
  targetMonth: plan.targetMonth,
  replaces,
  details: plan.details,
})

function Builder({ plans, phrase }: { plans: PlansData; phrase: string }) {
  const router = useRouter()
  const toast = useToast()
  const { save, saving } = usePlanActions()
  const { today } = plans
  /** O id nasce com a tela: tocar duas vezes em guardar não cria dois planos. */
  const [id] = useState(() => crypto.randomUUID())
  const [priority] = useState(() =>
    Math.min(99, Math.max(0, ...plans.items.map((i) => i.input.priority)) + 1),
  )
  const start = (text: string) => {
    const draft = readPhrase(text)
    return draft === null
      ? null
      : { plan: planFromDraft(draft, { id, priority, today }), replaces: draft.replaces }
  }
  const [building, setBuilding] = useState(() => (phrase === '' ? null : start(phrase)))
  const [done, setDone] = useState<ReadonlySet<PlanQuestionId>>(new Set())
  const [text, setText] = useState('')
  const [problem, setProblem] = useState<string | null>(null)

  const open = (words: string) => {
    const next = words.trim() === '' ? null : start(words)
    if (next === null) {
      haptic.reject()
      setProblem('Conte o que você quer comprar, como “quero um violão de 800”.')
      return
    }
    haptic.tick()
    setProblem(null)
    setText('')
    setBuilding(next)
  }

  if (building === null) {
    return (
      <View style={styles.stack}>
        <Txt as="verdict" accessibilityRole="header">
          O que você quer comprar?
        </Txt>
        <Txt tone="sub">
          Escreva do seu jeito. Se já souber o preço e a data, pode pôr na mesma frase.
        </Txt>
        <Field
          label="Seu plano"
          value={text}
          onChangeText={(next) => {
            setProblem(null)
            setText(next)
          }}
          placeholder="Quero um carro de 40 mil em 2028"
          maxLength={160}
          autoFocus
          returnKeyType="next"
          submitBehavior="submit"
          onSubmitEditing={() => {
            open(text)
          }}
          {...(problem !== null && { error: problem })}
        />
        <View style={styles.bleed}>
          <ChipRow>
            {IDEAS.map((idea) => (
              <Chip
                key={idea}
                title={idea}
                onPress={() => {
                  open(idea)
                }}
              />
            ))}
          </ChipRow>
        </View>
        <Button
          title="Continuar"
          onPress={() => {
            open(text)
          }}
        />
      </View>
    )
  }

  const { plan, replaces } = building
  const questions = draftQuestions(draftOf(plan, replaces)).filter((q) => !done.has(q.id))
  const [question] = questions

  const move = (next: PlanInput, answered: PlanQuestionId) => {
    setBuilding({ plan: next, replaces })
    setDone((old) => new Set([...old, answered]))
    setText('')
    setProblem(null)
  }
  const answer = (asked: PlanQuestion) => {
    // Renda e gasto valem para todos os planos: o plano aberto pergunta, se faltar.
    if (asked.id === 'income' || asked.id === 'spending') return
    const next = answerPlan(plan, asked.id, text, today)
    if (next === null) {
      haptic.reject()
      setProblem(NOT_READ)
      return
    }
    haptic.tick()
    move(next, asked.id)
  }
  const submit = async () => {
    const error = await save(plan, { isNew: true })
    if (error !== null) {
      setProblem(error)
      return
    }
    toast({ text: `${plan.title} entrou nos seus planos.` })
    router.replace(`/plano/${plan.id}`)
  }

  return (
    <View style={styles.stack}>
      <Preview plans={plans} plan={plan} />
      {question !== undefined && (
        <Animated.View
          key={question.id}
          entering={FadeInRight.duration(motion.quick)}
          style={styles.stack}
        >
          <Txt as="statement" accessibilityRole="header">
            {question.text}
          </Txt>
          <AnswerField
            question={question}
            label="Sua resposta"
            value={text}
            problem={problem}
            onChange={(next) => {
              setProblem(null)
              setText(next)
            }}
            onSubmit={() => {
              answer(question)
            }}
          />
          <Button
            title="Continuar"
            onPress={() => {
              answer(question)
            }}
          />
          {!question.required && (
            <LinkButton
              title="Não sei agora"
              onPress={() => {
                move(plan, question.id)
              }}
            />
          )}
        </Animated.View>
      )}
      {plan.title !== '' && plan.price !== null && (
        <Animated.View layout={LinearTransition} style={styles.stack}>
          {question === undefined && problem !== null && (
            <Txt as="footnote" tone="expenseText" accessibilityLiveRegion="assertive">
              {problem}
            </Txt>
          )}
          <Button
            title={saving ? 'Guardando…' : 'Guardar nos planos'}
            kind={question === undefined ? 'primary' : 'quiet'}
            disabled={saving}
            onPress={() => void submit()}
          />
        </Animated.View>
      )}
    </View>
  )
}

/** O plano como está até agora, já com a resposta quando há preço. */
function Preview({ plans, plan }: { plans: PlansData; plan: PlanInput }) {
  const ctx = usePlanText(plans)
  const { width } = useWindowDimensions()
  const evaluation = useMemo(() => {
    if (plan.price === null || plan.title === '') return null
    const all = evaluatePlans({
      ...plans.input,
      plans: [...plans.input.plans.filter((p) => p.id !== plan.id), plan],
    })
    return all.plans.find((p) => p.planId === plan.id) ?? null
  }, [plans.input, plan])
  const verdict = evaluation === null ? null : verdictText(evaluation, ctx)
  return (
    <Card style={styles.preview}>
      <StrokeArt
        name={planArt(plan.title, plan.kind)}
        progress={(evaluation?.progress?.percent ?? 0) / 100}
        width={Math.min(width - 140, 220)}
      />
      <Txt as="headline" align="center">
        {plan.title === '' ? 'Seu plano' : plan.title}
        {plan.price !== null && `, ${formatBRL(plan.price.cents)}`}
      </Txt>
      {verdict !== null && (
        <Animated.View entering={FadeIn.duration(motion.quick)} accessibilityLiveRegion="polite">
          <Txt as="title" align="center" tone={verdict.tone === 'good' ? 'income' : 'ink'}>
            {verdict.title}
          </Txt>
          <Txt as="subhead" tone="sub" align="center">
            {verdict.detail}
          </Txt>
        </Animated.View>
      )}
    </Card>
  )
}

const styles = StyleSheet.create({
  page: { paddingHorizontal: space.gutter },
  stack: { gap: 16 },
  bleed: { marginHorizontal: -space.gutter },
  preview: { alignItems: 'center', gap: 10, paddingVertical: 20 },
})
