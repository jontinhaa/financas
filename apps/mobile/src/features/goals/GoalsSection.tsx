/** Metas: para onde vai a sobra de cada fechamento, com quanto já tem e quanto falta. */
import {
  GOAL_NAME_MAX_LENGTH,
  loadGoals,
  type GoalProgress,
} from '@financas/app-data/goals/goals.ts'
import { ok } from '@financas/app-data/ledger/domain/errors.ts'
import { useLedgerGateway } from '@financas/app-data/ledger/session/useLedger.ts'
import { formatBRL, formatMonth } from '@financas/app-data/lib/format.ts'
import { useLoad } from '@financas/app-data/lib/useLoad.ts'
import { useCallback, useState } from 'react'
import { StyleSheet, View } from 'react-native'

import { chart, color, radius } from '../../theme/tokens.ts'
import { Button, Group, LinkButton, Row, Section, Tile } from '../../ui/blocks.tsx'
import { Field } from '../../ui/Field.tsx'
import { Flag, Plus } from '../../ui/icons.ts'
import { MoneyField } from '../../ui/MoneyField.tsx'
import { useSheet, useUnsaved } from '../../ui/Sheet.tsx'
import { Txt } from '../../ui/Txt.tsx'
import { useAction } from '../../ui/useAction.ts'

function progressText({ savedCents, missingCents, goal }: GoalProgress): string {
  if (goal.targetCents === null) return `${formatBRL(savedCents)} anotados`
  return missingCents === 0
    ? `Chegou lá: ${formatBRL(savedCents)}`
    : `Faltam ${formatBRL(missingCents ?? 0)} de ${formatBRL(goal.targetCents)}`
}

/** Na lista cabe uma linha só: o que falta fica na folha. */
function rowText(item: GoalProgress): string {
  const { savedCents, missingCents, goal } = item
  return goal.targetCents === null || missingCents === 0
    ? progressText(item)
    : `${formatBRL(savedCents)} de ${formatBRL(goal.targetCents)}`
}

/** null = ainda lendo, ou não deu. */
export function useGoals(): GoalProgress[] | null {
  const gateway = useLedgerGateway()
  const load = useCallback(() => loadGoals(gateway), [gateway])
  const { result } = useLoad('metas', load)
  return result?.ok === true ? result.value : null
}

export function GoalsSection({ goals }: { goals: readonly GoalProgress[] }) {
  const sheet = useSheet()
  return (
    <Section title="Metas" detail="A sobra de cada fechamento vai para uma delas">
      <Group>
        {goals.map((item) => (
          <Row
            key={item.goal.id}
            leading={<Tile icon={Flag} tint={chart[2]} />}
            title={item.goal.name}
            detail={rowText(item)}
            trailing={
              item.percent === null ? undefined : (
                <Txt as="subheadMedium" tone="sub" tabular>
                  {item.percent}%
                </Txt>
              )
            }
            chevron
            onPress={() => {
              sheet.open({ title: item.goal.name, body: <GoalForm item={item} /> })
            }}
          />
        ))}
        <Row
          leading={<Tile icon={Plus} tint={color.link} />}
          title="Nova meta"
          detail="Para juntar sem data de compra"
          onPress={() => {
            sheet.open({ title: 'Nova meta', body: <GoalForm /> })
          }}
        />
      </Group>
    </Section>
  )
}

export function GoalForm({ item }: { item?: GoalProgress }) {
  const gateway = useLedgerGateway()
  const { close } = useSheet()
  const { run, saving } = useAction()
  const goal = item?.goal
  const [name, setName] = useState(goal?.name ?? '')
  const [target, setTarget] = useState(goal?.targetCents ?? 0)
  const [problem, setProblem] = useState<string>()
  useUnsaved([name, target])

  const save = async () => {
    const trimmed = name.trim()
    if (trimmed === '') {
      setProblem('Dê um nome para a meta.')
      return
    }
    const change = { name: trimmed, targetCents: target === 0 ? null : target }
    const done = await run(
      async () => {
        if (goal !== undefined) return gateway.updateGoal(goal.id, change)
        const made = await gateway.createGoal(trimmed)
        if (!made.ok || target === 0) return made
        const priced = await gateway.updateGoal(made.value.id, change)
        // A meta existe; se só o valor falhou, ele se ajeita depois.
        return priced.ok ? priced : ok(undefined)
      },
      goal === undefined ? `${trimmed} entrou nas metas.` : 'Meta atualizada.',
    )
    if (done) close()
  }
  const archive = async (id: string) => {
    const done = await run(
      () => gateway.updateGoal(id, { archived: true }),
      `${goal?.name ?? 'A meta'} saiu da lista.`,
      () => gateway.updateGoal(id, { archived: false }),
    )
    if (done) close()
  }

  return (
    <View style={styles.form}>
      {item !== undefined && (
        <View style={styles.now}>
          <Txt as="title">{formatBRL(item.savedCents)}</Txt>
          <Txt tone="sub">{progressText(item)}</Txt>
          {item.percent !== null && (
            <View style={styles.track}>
              <View style={[styles.fill, { width: `${String(item.percent)}%` as `${number}%` }]} />
            </View>
          )}
        </View>
      )}
      <Field
        label="Nome da meta"
        value={name}
        maxLength={GOAL_NAME_MAX_LENGTH}
        error={problem}
        onChangeText={(text) => {
          setProblem(undefined)
          setName(text)
        }}
      />
      <MoneyField label="Quanto quer juntar (se quiser)" cents={target} onChange={setTarget} />
      <Button
        title={saving ? 'Salvando…' : 'Salvar'}
        disabled={saving}
        onPress={() => void save()}
      />
      {item !== undefined && item.months.length > 0 && (
        <Group>
          {item.months.slice(0, 12).map((m) => (
            <Row
              key={m.id}
              title={formatMonth(m.month)}
              trailing={
                <Txt as="bodyMedium" tabular>
                  {formatBRL(m.amountCents)}
                </Txt>
              }
            />
          ))}
        </Group>
      )}
      <Txt as="footnote" tone="sub">
        É uma anotação: o app não move dinheiro. A sobra do mês entra pelo Fechamento.
      </Txt>
      {goal !== undefined && (
        <LinkButton title="Arquivar meta" onPress={() => void archive(goal.id)} />
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  form: { gap: 16 },
  now: { gap: 4 },
  track: {
    height: 8,
    marginTop: 8,
    borderRadius: radius.field,
    overflow: 'hidden',
    backgroundColor: color.onGlass,
  },
  fill: { height: 8, borderRadius: radius.field, backgroundColor: color.income },
})
