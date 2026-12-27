/** Regras de categoria: o que o app aprendeu quando a pessoa confirmou um lançamento. */
import { categoryLabel } from '@financas/app-data/ledger/domain/categoryTree.ts'
import type { CategoryRule } from '@financas/app-data/ledger/domain/types.ts'
import { ruleKeyOf } from '@financas/core'
import { useLedgerData, useLedgerGateway } from '@financas/app-data/ledger/session/useLedger.ts'
import { useLoad } from '@financas/app-data/lib/useLoad.ts'
import { useCallback, useState } from 'react'
import { StyleSheet, View } from 'react-native'

import { space } from '../../theme/tokens.ts'
import { Empty, Group, LinkButton, Row, Section, Tile } from '../../ui/blocks.tsx'
import { Field } from '../../ui/Field.tsx'
import { ListChecks } from '../../ui/icons.ts'
import { PushScreen } from '../../ui/PushScreen.tsx'
import { useSheet } from '../../ui/Sheet.tsx'
import { ScreenSkeleton } from '../../ui/Skeleton.tsx'
import { Txt } from '../../ui/Txt.tsx'
import { useAction } from '../../ui/useAction.ts'
import { CategoryPicker } from '../entry/pickers.tsx'
import { lookOf } from '../ledger/categoryLook.ts'
import { useEntryHistory } from '../entry/useEntryHistory.ts'
import { ruleName } from '../notices/niceName.ts'
import { Failure } from '../session/Failure.tsx'

/** Acima disto, procurar é mais rápido que rolar. */
const SEARCH_FROM = 12

export function RulesScreen() {
  const gateway = useLedgerGateway()
  const load = useCallback(() => gateway.listRules(), [gateway])
  const { result, reload } = useLoad('regras', load)
  return (
    <PushScreen title="Regras">
      {result === null && <ScreenSkeleton />}
      {result?.ok === false && <Failure error={result.error} onRetry={reload} />}
      {result?.ok === true && <Rules rules={result.value} onChanged={reload} />}
    </PushScreen>
  )
}

const plain = (text: string) =>
  text.toLocaleLowerCase('pt-BR').normalize('NFD').replace(/\p{M}/gu, '')

function Rules({ rules, onChanged }: { rules: readonly CategoryRule[]; onChanged: () => void }) {
  const { categories } = useLedgerData()
  const sheet = useSheet()
  const nameOf = useRuleNames()
  const [query, setQuery] = useState('')
  if (rules.length === 0) {
    return (
      <Section first>
        <Empty
          icon={ListChecks}
          title="Nenhuma regra ainda"
          text="Elas nascem quando você confirma um lançamento importado. No próximo igual, a categoria já vem escolhida."
        />
      </Section>
    )
  }
  const wanted = plain(query.trim())
  const shown = rules.filter((rule) => {
    const category = categories.find((c) => c.id === rule.categoryId)
    return plain(`${rule.pattern} ${category?.name ?? ''}`).includes(wanted)
  })
  return (
    <>
      {rules.length >= SEARCH_FROM && (
        <View style={styles.search}>
          <Field
            label="Procurar"
            value={query}
            onChangeText={setQuery}
            autoCorrect={false}
            returnKeyType="search"
          />
        </View>
      )}
      <Section
        first={rules.length < SEARCH_FROM}
        detail="Quando a descrição tiver este nome, a categoria já vem escolhida"
      >
        {shown.length === 0 ? (
          <Txt tone="sub">Nenhuma regra com esse nome.</Txt>
        ) : (
          <Group>
            {shown.map((rule) => {
              const category = categories.find((c) => c.id === rule.categoryId) ?? null
              const look = lookOf(category)
              return (
                <Row
                  key={rule.id}
                  leading={<Tile icon={look.icon} tint={look.tint} />}
                  title={nameOf(rule.pattern)}
                  detailLines={2}
                  detail={`${category === null ? 'Sem categoria' : categoryLabel(category, categories)} · ${times(rule.hits)}`}
                  chevron
                  onPress={() => {
                    sheet.open({
                      title: nameOf(rule.pattern),
                      body: <RuleForm rule={rule} onChanged={onChanged} />,
                    })
                  }}
                />
              )
            })}
          </Group>
        )}
      </Section>
    </>
  )
}

/** A regra guarda o nome sem acento; o lançamento mais novo dela sabe como se escreve. */
function useRuleNames(): (pattern: string) => string {
  const { rows } = useEntryHistory()
  return (pattern) =>
    rows.findLast((t) => ruleKeyOf(t.description) === pattern)?.description ?? ruleName(pattern)
}

const times = (hits: number) =>
  hits === 1 ? 'usada 1 vez' : `usada ${hits.toLocaleString('pt-BR')} vezes`

function RuleForm({ rule, onChanged }: { rule: CategoryRule; onChanged: () => void }) {
  const gateway = useLedgerGateway()
  const { categories } = useLedgerData()
  const { close } = useSheet()
  const { run } = useAction()
  const kind = categories.find((c) => c.id === rule.categoryId)?.kind ?? 'expense'
  const finish = (done: boolean) => {
    if (!done) return
    onChanged()
    close()
  }
  return (
    <View style={styles.form}>
      <Txt as="footnote" tone="sub">
        Vale para os próximos. O que já foi lançado não muda.
      </Txt>
      <CategoryPicker
        kind={kind}
        value={rule.categoryId}
        required
        onChange={(category) => {
          if (category === null || category.id === rule.categoryId) return
          void run(
            () => gateway.updateRule(rule.id, category.id),
            `Agora vai para ${category.name}.`,
            async () => {
              const back = await gateway.updateRule(rule.id, rule.categoryId)
              onChanged()
              return back
            },
          ).then(finish)
        }}
      />
      <LinkButton
        danger
        title="Excluir a regra"
        onPress={() =>
          void run(
            () => gateway.deleteRule(rule.id),
            'Regra excluída.',
            async () => {
              const back = await gateway.learnRules([
                { pattern: rule.pattern, categoryId: rule.categoryId },
              ])
              onChanged()
              return back
            },
          ).then(finish)
        }
      />
    </View>
  )
}

const styles = StyleSheet.create({
  search: { paddingHorizontal: space.gutter },
  form: { gap: 16 },
})
