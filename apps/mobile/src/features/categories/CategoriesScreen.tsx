/** Categorias: criar, renomear, pôr uma dentro da outra e arquivar. */
import { buildCategoryTree, categoryLabel } from '@financas/app-data/ledger/domain/categoryTree.ts'
import { categoryFormSchema } from '@financas/app-data/ledger/domain/schemas.ts'
import type { Category } from '@financas/app-data/ledger/domain/types.ts'
import { useLedgerData, useLedgerGateway } from '@financas/app-data/ledger/session/useLedger.ts'
import { fieldErrors } from '@financas/app-data/lib/fieldErrors.ts'
import { CATEGORY_NAME_MAX_LENGTH, type TransactionKind } from '@financas/core'
import { useRouter } from 'expo-router'
import { useState } from 'react'
import { StyleSheet, View } from 'react-native'

import { chart, color, space } from '../../theme/tokens.ts'
import { Button, Empty, Group, LinkButton, Row, Section, Tile } from '../../ui/blocks.tsx'
import { Chip } from '../../ui/Chip.tsx'
import { Field } from '../../ui/Field.tsx'
import { haptic } from '../../ui/haptics.ts'
import { CornerDownRight, ListChecks, Plus, Tag } from '../../ui/icons.ts'
import { PushScreen } from '../../ui/PushScreen.tsx'
import { Segmented } from '../../ui/Segmented.tsx'
import { useSheet, useUnsaved } from '../../ui/Sheet.tsx'
import { ScreenSkeleton } from '../../ui/Skeleton.tsx'
import { Txt } from '../../ui/Txt.tsx'
import { useAction } from '../../ui/useAction.ts'
import { lookOf } from '../ledger/categoryLook.ts'
import { Failure } from '../session/Failure.tsx'

export function CategoriesScreen() {
  const data = useLedgerData()
  return (
    <PushScreen title="Categorias">
      {data.status === 'loading' && <ScreenSkeleton />}
      {data.status === 'error' && <Failure error={data.error ?? 'unknown'} onRetry={data.reload} />}
      {data.status === 'ready' && <Categories />}
    </PushScreen>
  )
}

function Categories() {
  const { categories } = useLedgerData()
  const sheet = useSheet()
  const router = useRouter()
  const [kind, setKind] = useState<TransactionKind>('expense')
  const active = categories.filter((c) => c.archivedAt === null)
  const tree = buildCategoryTree(active, kind)
  const archived = categories.filter((c) => c.archivedAt !== null && c.kind === kind)
  const open = (category?: Category) => () => {
    sheet.open({
      title: category?.name ?? `Nova categoria de ${kind === 'expense' ? 'gasto' : 'receita'}`,
      body: <CategoryForm kind={kind} {...(category !== undefined && { editing: category })} />,
    })
  }
  return (
    <>
      <View style={styles.gutter}>
        <Segmented
          label="Tipo"
          options={[
            { value: 'expense', label: 'Gastos' },
            { value: 'income', label: 'Receitas' },
          ]}
          value={kind}
          onChange={setKind}
        />
      </View>
      <Section>
        {tree.length === 0 ? (
          <Empty icon={Tag} title="Nenhuma categoria ativa aqui" />
        ) : (
          <Group>
            {tree.flatMap(({ category, children }) => {
              const look = lookOf(category)
              return [
                <Row
                  key={category.id}
                  leading={<Tile icon={look.icon} tint={look.tint} />}
                  title={category.name}
                  chevron
                  onPress={open(category)}
                />,
                ...children.map((child) => (
                  <Row
                    key={child.id}
                    leading={
                      <View style={styles.child}>
                        <CornerDownRight size={18} color={color.faint} />
                      </View>
                    }
                    title={child.name}
                    label={`${child.name}, dentro de ${category.name}`}
                    chevron
                    onPress={open(child)}
                  />
                )),
              ]
            })}
            <Row
              leading={<Tile icon={Plus} tint={color.link} />}
              title="Nova categoria"
              onPress={open()}
            />
          </Group>
        )}
        {tree.length === 0 && (
          <View style={styles.add}>
            <Button kind="quiet" title="Nova categoria" onPress={open()} />
          </View>
        )}
      </Section>

      <Section title="Regras e tags">
        <Group>
          <Row
            leading={<Tile icon={ListChecks} tint={chart[5]} />}
            title="Regras"
            detail="O nome que já vem com categoria"
            chevron
            onPress={() => {
              router.push('/categorias/regras')
            }}
          />
          <Row
            leading={<Tile icon={Tag} tint={chart[4]} />}
            title="Tags"
            detail="Juntam os gastos de uma viagem"
            chevron
            onPress={() => {
              router.push('/categorias/tags')
            }}
          />
        </Group>
      </Section>

      {archived.length > 0 && <Archived categories={archived} />}
    </>
  )
}

function Archived({ categories }: { categories: readonly Category[] }) {
  const gateway = useLedgerGateway()
  const { categories: all, reload } = useLedgerData()
  const { run, saving } = useAction()
  const [shown, setShown] = useState(false)
  if (!shown) {
    return (
      <Section>
        <LinkButton
          title={`Ver arquivadas (${String(categories.length)})`}
          onPress={() => {
            setShown(true)
          }}
        />
      </Section>
    )
  }
  return (
    <Section title="Arquivadas" detail="Os lançamentos delas continuam no histórico">
      <Group inset={16}>
        {categories.map((category) => (
          <Row
            key={category.id}
            title={categoryLabel(category, all)}
            titleLines={2}
            trailing={
              <Chip
                title="Trazer de volta"
                label={`Trazer ${category.name} de volta`}
                onPress={() => {
                  if (saving) return
                  void run(
                    () => gateway.setCategoryArchived(category.id, false),
                    `${category.name} voltou.`,
                  ).then((done) => {
                    if (done) reload()
                  })
                }}
              />
            }
          />
        ))}
      </Group>
    </Section>
  )
}

/** O tipo vem da aba e não muda depois. */
function CategoryForm({ kind, editing }: { kind: TransactionKind; editing?: Category }) {
  const gateway = useLedgerGateway()
  const { categories, reload } = useLedgerData()
  const { close } = useSheet()
  const { run, saving } = useAction()
  const [name, setName] = useState(editing?.name ?? '')
  const [parentId, setParentId] = useState(editing?.parentId ?? null)
  const [errors, setErrors] = useState<Record<string, string>>({})
  useUnsaved([name, parentId])

  const children = editing === undefined ? [] : categories.filter((c) => c.parentId === editing.id)
  // Mãe possível: principal, ativa e do mesmo tipo. A atual entra mesmo arquivada,
  // para salvar o nome não tirar a subcategoria de dentro dela.
  const parents = categories.filter(
    (c) =>
      c.kind === kind &&
      c.parentId === null &&
      c.id !== editing?.id &&
      (c.archivedAt === null || c.id === editing?.parentId),
  )

  const finish = (done: boolean) => {
    if (!done) return
    reload()
    close()
  }
  const save = async () => {
    const parsed = categoryFormSchema.safeParse({ name, kind, parentId: parentId ?? '' })
    if (!parsed.success) {
      haptic.reject()
      setErrors(fieldErrors(parsed.error))
      return
    }
    setErrors({})
    const input = parsed.data
    finish(
      await run(
        () =>
          editing === undefined
            ? gateway.createCategory(input)
            : gateway.updateCategory(editing.id, { name: input.name, parentId: input.parentId }),
        editing === undefined ? `${input.name} criada.` : `${input.name} salva.`,
      ),
    )
  }
  const archive = async (category: Category) => {
    if (children.some((c) => c.archivedAt === null)) {
      haptic.reject()
      setErrors({ archive: 'Ela tem subcategorias ativas. Arquive ou mude essas antes.' })
      return
    }
    finish(
      await run(
        () => gateway.setCategoryArchived(category.id, true),
        `${category.name} foi arquivada.`,
        async () => {
          const back = await gateway.setCategoryArchived(category.id, false)
          reload()
          return back
        },
      ),
    )
  }

  return (
    <View style={styles.form}>
      <Field
        label="Nome"
        value={name}
        maxLength={CATEGORY_NAME_MAX_LENGTH}
        error={errors.name}
        autoFocus={editing === undefined}
        returnKeyType="done"
        onChangeText={setName}
      />
      {children.length > 0 ? (
        <Txt as="footnote" tone="sub">
          Ela tem subcategorias, então fica como principal.
        </Txt>
      ) : (
        parents.length > 0 && (
          <View style={styles.block}>
            <Txt as="subheadMedium" tone="sub">
              Dentro de
            </Txt>
            <View style={styles.wrap}>
              {[null, ...parents].map((parent) => (
                <Chip
                  key={parent?.id ?? 'nenhuma'}
                  title={parent?.name ?? 'Nenhuma'}
                  selected={(parent?.id ?? null) === parentId}
                  onPress={() => {
                    haptic.tick()
                    setParentId(parent?.id ?? null)
                  }}
                />
              ))}
            </View>
          </View>
        )
      )}
      {(errors.parentId ?? errors.archive) !== undefined && (
        <Txt as="footnote" tone="expenseText" accessibilityLiveRegion="polite">
          {errors.parentId ?? errors.archive}
        </Txt>
      )}
      <Button
        title={saving ? 'Salvando…' : editing === undefined ? 'Criar categoria' : 'Salvar'}
        disabled={saving}
        onPress={() => void save()}
      />
      {editing !== undefined && (
        <LinkButton title="Arquivar" onPress={() => void archive(editing)} />
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  gutter: { paddingHorizontal: space.gutter },
  child: { width: 40, alignItems: 'center' },
  add: { marginTop: 14 },
  form: { gap: 16 },
  block: { gap: 8 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
})
