/** Formulários de um plano: responder uma pergunta, ajustar os custos e editar o resto. */
import { useLedgerGateway } from '@financas/app-data/ledger/session/useLedger.ts'
import type { PlanItem, PlansData } from '@financas/app-data/plans/session/loadPlans.ts'
import { formatBRL } from '@financas/app-data/lib/format.ts'
import {
  answerPlan,
  moneyFromText,
  planMonth,
  shiftMonth,
  monthOf,
  VEHICLE_DEFAULTS,
  WISH_TITLE_MAX_LENGTH,
  type CostLineId,
  type PlanInput,
  type PlanQuestion,
  type YearMonth,
} from '@financas/core'
import { useState } from 'react'
import { Linking, StyleSheet, View } from 'react-native'

import { Button, LinkButton } from '../../ui/blocks.tsx'
import { Chip } from '../../ui/Chip.tsx'
import { Field } from '../../ui/Field.tsx'
import { MoneyField } from '../../ui/MoneyField.tsx'
import { useSheet, useUnsaved } from '../../ui/Sheet.tsx'
import { SwitchRow } from '../../ui/SwitchRow.tsx'
import { useToast } from '../../ui/Toast.tsx'
import { Txt } from '../../ui/Txt.tsx'
import { usePlanActions } from './usePlanActions.ts'

const PLACEHOLDERS: Record<PlanQuestion['answer'], string> = {
  text: 'um violão, uma viagem…',
  money: 'R$ 1.500 ou “uns 40 mil”',
  month: 'julho, ou em 6 meses',
  number: '800',
}

/** O campo de uma pergunta, igual no plano novo e no plano aberto. */
export function AnswerField({
  question,
  value,
  onChange,
  onSubmit,
  problem,
  label,
}: {
  question: PlanQuestion
  value: string
  onChange: (text: string) => void
  onSubmit: () => void
  problem: string | null
  label: string
}) {
  const { help } = question
  return (
    <View style={styles.answer}>
      <Field
        label={label}
        value={value}
        onChangeText={onChange}
        autoFocus
        placeholder={PLACEHOLDERS[question.answer]}
        maxLength={120}
        returnKeyType="done"
        submitBehavior="submit"
        onSubmitEditing={onSubmit}
        {...(problem !== null && { error: problem })}
      />
      {help !== null && (
        <LinkButton
          title={help.label}
          onPress={() => {
            void Linking.openURL(help.url)
          }}
        />
      )}
    </View>
  )
}

export const NOT_READ = 'Não entendi. Escreva só o valor, a data ou o nome.'

export function QuestionForm({
  plans,
  item,
  question,
}: {
  plans: PlansData
  item: PlanItem
  question: PlanQuestion
}) {
  const gateway = useLedgerGateway()
  const { close } = useSheet()
  const toast = useToast()
  const { save, once, saving } = usePlanActions()
  const [text, setText] = useState('')
  useUnsaved(text)
  const [problem, setProblem] = useState<string | null>(null)

  const submit = async () => {
    const { id } = question
    let error: string | null
    if (id === 'income' || id === 'spending') {
      const cents = moneyFromText(text)
      if (cents === null || cents === 0) {
        setProblem(NOT_READ)
        return
      }
      const field = id === 'income' ? 'incomeCents' : 'spendingCents'
      error = await once(() => gateway.savePlanSettings({ ...plans.settings, [field]: cents }))
    } else {
      const next = answerPlan(item.input, id, text, plans.today)
      if (next === null) {
        setProblem(NOT_READ)
        return
      }
      error = await save(next)
    }
    if (error !== null) {
      setProblem(error)
      return
    }
    close()
    toast({ text: 'Anotado. A conta já mudou.' })
  }

  return (
    <View style={styles.form}>
      <AnswerField
        question={question}
        label={question.text}
        value={text}
        onChange={(next) => {
          setProblem(null)
          setText(next)
        }}
        onSubmit={() => void submit()}
        problem={problem}
      />
      <Button
        title={saving ? 'Salvando…' : 'Responder'}
        disabled={saving}
        onPress={() => void submit()}
      />
    </View>
  )
}

/** Custos que a pessoa pode trocar. Desvalorização e combustível saem de outros números. */
const EDITABLE = new Set<CostLineId>([
  'trip_buffer',
  'vehicle_tax',
  'licensing',
  'insurance',
  'maintenance',
  'replaced',
])

export function CostsForm({ item }: { item: PlanItem }) {
  const { close } = useSheet()
  const toast = useToast()
  const { save, saving } = usePlanActions()
  const { input, evaluation } = item
  const vehicle = input.kind === 'car' || input.kind === 'motorcycle' ? input.kind : null
  const lines = (evaluation.cost?.lines ?? []).filter((l) => EDITABLE.has(l.id))
  const [costs, setCosts] = useState(input.details.costs ?? {})
  const [km, setKm] = useState(
    vehicle === null
      ? ''
      : String(input.details.kmPerMonth ?? VEHICLE_DEFAULTS[vehicle].kmPerMonth),
  )
  const [problem, setProblem] = useState<string | null>(null)

  useUnsaved([costs, km])

  const submit = async () => {
    const kmPerMonth = Number(km.replace(/\D/g, ''))
    const next: PlanInput = {
      ...input,
      details: {
        ...input.details,
        costs,
        ...(vehicle !== null &&
          kmPerMonth !== VEHICLE_DEFAULTS[vehicle].kmPerMonth && { kmPerMonth }),
      },
    }
    const error = await save(next)
    if (error !== null) {
      setProblem(error)
      return
    }
    close()
    toast({ text: 'Custos ajustados. A conta já mudou.' })
  }

  return (
    <View style={styles.form}>
      {lines.map((line) => {
        const typed = costs[line.id]
        return (
          <MoneyField
            key={line.id}
            label={`${line.label}${line.when === 'monthly' ? ', por mês' : ''}`}
            cents={typed ?? 0}
            // Vazio continua sendo a suposição, que aparece como dica.
            placeholder={`Suposição: ${formatBRL(Math.abs(line.cents))}`}
            onChange={(cents) => {
              setProblem(null)
              setCosts((old) => {
                const rest = Object.fromEntries(
                  Object.entries(old).filter(([id]) => id !== line.id),
                )
                return cents === 0 ? rest : { ...rest, [line.id]: cents }
              })
            }}
          />
        )
      })}
      {vehicle !== null && (
        <Field
          label="Quilômetros por mês"
          value={km}
          keyboardType="number-pad"
          maxLength={6}
          onChangeText={setKm}
        />
      )}
      {problem !== null && (
        <Txt as="footnote" tone="expenseText" accessibilityLiveRegion="assertive">
          {problem}
        </Txt>
      )}
      <Button
        title={saving ? 'Salvando…' : 'Salvar'}
        disabled={saving}
        onPress={() => void submit()}
      />
    </View>
  )
}

const MONTHS_AHEAD = [3, 6, 12, 24] as const

export function EditPlanForm({ plans, item }: { plans: PlansData; item: PlanItem }) {
  const { close } = useSheet()
  const toast = useToast()
  const { save, saving } = usePlanActions()
  const [draft, setDraft] = useState<PlanInput>(item.input)
  useUnsaved(draft)
  const [problem, setProblem] = useState<string | null>(null)
  const change = (part: Partial<PlanInput>) => {
    setProblem(null)
    setDraft((old) => ({ ...old, ...part }))
  }
  const now = monthOf(plans.today)
  const options: YearMonth[] = MONTHS_AHEAD.map((n) => shiftMonth(now, n))
  if (draft.targetMonth !== null && !options.includes(draft.targetMonth)) {
    options.unshift(draft.targetMonth)
  }
  const first = Math.min(...plans.items.map((i) => i.input.priority))
  const isFirst = item.input.priority <= first

  const submit = async () => {
    if (draft.title.trim() === '') {
      setProblem('Dê um nome ao plano.')
      return
    }
    if ((draft.price?.cents ?? 0) <= 0) {
      setProblem('Digite o preço.')
      return
    }
    const error = await save(draft)
    if (error !== null) {
      setProblem(error)
      return
    }
    close()
    toast({ text: 'Plano atualizado.' })
  }

  return (
    <View style={styles.form}>
      <Field
        label="Nome"
        value={draft.title}
        maxLength={WISH_TITLE_MAX_LENGTH}
        onChangeText={(title) => {
          change({ title })
        }}
      />
      <MoneyField
        label="Preço"
        cents={draft.price?.cents ?? 0}
        onChange={(cents) => {
          change({ price: { cents, source: 'typed', asOf: plans.today } })
        }}
      />
      <View style={styles.group}>
        <Txt as="subheadMedium" tone="sub">
          Quando você quer
        </Txt>
        <View style={styles.chips}>
          <Chip
            title="Sem pressa"
            selected={draft.targetMonth === null}
            onPress={() => {
              change({ targetMonth: null, targetIsFirm: false })
            }}
          />
          {options.map((month) => (
            <Chip
              key={month}
              title={planMonth(month, plans.today)}
              selected={draft.targetMonth === month}
              onPress={() => {
                change({ targetMonth: month })
              }}
            />
          ))}
        </View>
      </View>
      {draft.targetMonth !== null && (
        <SwitchRow
          title="Essa data não pode mudar"
          value={draft.targetIsFirm}
          onChange={(targetIsFirm) => {
            change({ targetIsFirm })
          }}
        />
      )}
      <MoneyField
        label="Quanto entra vendendo o antigo"
        cents={draft.tradeInCents}
        onChange={(tradeInCents) => {
          change({ tradeInCents })
        }}
      />
      <MoneyField
        label="Já guardado fora das contas do app"
        cents={draft.savedElsewhereCents}
        onChange={(savedElsewhereCents) => {
          change({ savedElsewhereCents })
        }}
      />
      {!isFirst && (
        <SwitchRow
          title="Colocar na frente dos outros"
          value={draft.priority < first}
          onChange={(front) => {
            change({ priority: front ? Math.max(1, first - 1) : item.input.priority })
          }}
        />
      )}
      {problem !== null && (
        <Txt as="footnote" tone="expenseText" accessibilityLiveRegion="assertive">
          {problem}
        </Txt>
      )}
      <Button
        title={saving ? 'Salvando…' : 'Salvar'}
        disabled={saving}
        onPress={() => void submit()}
      />
    </View>
  )
}

const styles = StyleSheet.create({
  form: { gap: 16 },
  answer: { gap: 6 },
  group: { gap: 8 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
})
