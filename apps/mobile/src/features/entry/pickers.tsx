/** As escolhas do lançamento, cada uma numa página dentro da folha. */
import {
  buildCategoryTree,
  selectableCategories,
} from '@financas/app-data/ledger/domain/categoryTree.ts'
import { installmentsPreview, statementTitle } from '@financas/app-data/card/domain/cardText.ts'
import { LEDGER_ERROR_MESSAGES } from '@financas/app-data/ledger/domain/errors.ts'
import type { Account, CardSettings, Category } from '@financas/app-data/ledger/domain/types.ts'
import {
  useBalances,
  useLedgerData,
  useLedgerGateway,
} from '@financas/app-data/ledger/session/useLedger.ts'
import { formatBRL } from '@financas/app-data/lib/format.ts'
import {
  CATEGORY_NAME_MAX_LENGTH,
  installmentSchedule,
  MAX_CARD_INSTALLMENTS,
  MAX_TAGS_PER_TRANSACTION,
  TAG_NAME_MAX_LENGTH,
  type Cents,
  type LocalDate,
  type TransactionKind,
} from '@financas/core'
import { useState } from 'react'
import { StyleSheet, View } from 'react-native'

import { color } from '../../theme/tokens.ts'
import { Button, Group, Row, Tile } from '../../ui/blocks.tsx'
import { Chip } from '../../ui/Chip.tsx'
import { Field } from '../../ui/Field.tsx'
import { haptic } from '../../ui/haptics.ts'
import { Check, Tag } from '../../ui/icons.ts'
import { Press } from '../../ui/Press.tsx'
import { Txt } from '../../ui/Txt.tsx'
import { ACCOUNT_LOOKS } from '../accounts/looks.ts'
import { lookOf } from '../ledger/categoryLook.ts'

/** Nome novo sem sair do lançamento. */
export function CreateField({
  label,
  example,
  maxLength,
  onCreate,
}: {
  label: string
  /** Aparece no campo vazio: diz para que ele serve. */
  example: string
  maxLength: number
  onCreate: (name: string) => Promise<string | null>
}) {
  const [name, setName] = useState('')
  const [error, setError] = useState<string | undefined>(undefined)
  const [busy, setBusy] = useState(false)
  const submit = async () => {
    if (busy || name.trim() === '') return
    setBusy(true)
    const problem = await onCreate(name.trim())
    setBusy(false)
    if (problem === null) setName('')
    else {
      haptic.reject()
      setError(problem)
    }
  }
  return (
    <View style={styles.create}>
      <Field
        label={label}
        placeholder={`Ex.: ${example}`}
        value={name}
        maxLength={maxLength}
        error={error}
        returnKeyType="done"
        onChangeText={(text) => {
          setName(text)
          setError(undefined)
        }}
        onSubmitEditing={() => void submit()}
      />
      {/* Sempre à vista: escondido até digitar, o campo parecia um bloco solto. */}
      <Button
        title="Criar"
        label={`Criar: ${label}`}
        kind="quiet"
        disabled={busy || name.trim() === ''}
        onPress={() => void submit()}
      />
    </View>
  )
}

export function CategoryPicker({
  kind,
  value,
  required = false,
  onChange,
}: {
  kind: TransactionKind
  value: string | null
  /** Sem a opção "Sem categoria". */
  required?: boolean
  onChange: (category: Category | null) => void
}) {
  const gateway = useLedgerGateway()
  const { categories, reload } = useLedgerData()
  const tree = buildCategoryTree(selectableCategories(categories, value), kind)
  const selected = categories.find((c) => c.id === value) ?? null
  const openRoot = selected?.parentId ?? selected?.id ?? null
  const children = tree.find((n) => n.category.id === openRoot)?.children ?? []
  return (
    <View style={styles.page}>
      <View style={styles.grid}>
        {[...tree.map((n) => n.category), ...(required ? [] : [null])].map((category) => {
          const look = lookOf(category)
          const on = category === null ? value === null : category.id === openRoot
          return (
            <Press
              key={category?.id ?? 'nenhuma'}
              style={[styles.option, on && styles.on]}
              accessibilityState={{ selected: on }}
              accessibilityLabel={category?.name ?? 'Sem categoria'}
              onPress={() => {
                haptic.tick()
                onChange(category)
              }}
            >
              <Tile icon={look.icon} tint={look.tint} size={44} />
              <Txt as="caption" align="center" numberOfLines={2}>
                {category?.name ?? 'Sem categoria'}
              </Txt>
            </Press>
          )
        })}
      </View>
      {children.length > 0 && (
        <View style={styles.wrap}>
          {children.map((child) => (
            <Chip
              key={child.id}
              title={child.name}
              selected={child.id === value}
              onPress={() => {
                haptic.tick()
                onChange(child)
              }}
            />
          ))}
        </View>
      )}
      <CreateField
        label="Nova categoria"
        example="Educação"
        maxLength={CATEGORY_NAME_MAX_LENGTH}
        onCreate={async (name) => {
          const created = await gateway.createCategory({ name, kind, parentId: null })
          if (!created.ok) return LEDGER_ERROR_MESSAGES[created.error]
          reload()
          onChange(created.value)
          return null
        }}
      />
    </View>
  )
}

export function AccountPicker({
  value,
  accounts,
  onChange,
}: {
  value: string | null
  accounts: readonly Account[]
  onChange: (id: string) => void
}) {
  const balances = useBalances()
  return (
    <View style={styles.page}>
      <Group onGlass>
        {accounts.map((a) => {
          const look = ACCOUNT_LOOKS[a.kind]
          const cents = balances.status === 'ready' ? balances.byAccount.get(a.id) : undefined
          return (
            <Row
              key={a.id}
              leading={<Tile icon={look.icon} tint={look.tint} />}
              title={a.name}
              detail={
                a.kind === 'credit_card' || cents === undefined
                  ? look.name
                  : `${look.name} · ${formatBRL(cents)}`
              }
              trailing={a.id === value ? <Check size={22} color={color.link} /> : undefined}
              label={`${a.name}, ${look.name}${a.id === value ? ', escolhida' : ''}`}
              onPress={() => {
                haptic.tick()
                onChange(a.id)
              }}
            />
          )
        })}
      </Group>
    </View>
  )
}

export function InstallmentsPicker({
  value,
  cents,
  purchasedOn,
  card,
  onChange,
}: {
  value: number
  cents: Cents
  purchasedOn: LocalDate
  card: CardSettings
  onChange: (count: number) => void
}) {
  return (
    <View style={styles.page}>
      <View style={styles.wrap}>
        {Array.from({ length: MAX_CARD_INSTALLMENTS }, (_, i) => i + 1).map((n) => (
          <Chip
            key={n}
            title={n === 1 ? 'À vista' : `${String(n)}×`}
            selected={n === value}
            onPress={() => {
              haptic.tick()
              onChange(n)
            }}
          />
        ))}
      </View>
      <Txt as="footnote" tone="sub">
        {installmentHint(value, cents, purchasedOn, card)}
      </Txt>
    </View>
  )
}

export function installmentHint(
  count: number,
  cents: Cents,
  purchasedOn: LocalDate,
  card: CardSettings,
): string {
  if (count < 2) return 'O valor inteiro cai numa fatura só.'
  if (cents < count) return 'Digite o valor total da compra: o app divide, uma parcela por fatura.'
  const parcels = installmentSchedule({ purchasedOn, totalCents: -cents, count, cycle: card })
  const [first] = parcels
  if (first === undefined) return ''
  return `${installmentsPreview(parcels.map((p) => p.amountCents))}. A 1ª cai na ${statementTitle(first.statementMonth).toLowerCase()}.`
}

export function TagsPicker({
  value,
  onChange,
}: {
  value: readonly string[]
  onChange: (ids: readonly string[]) => void
}) {
  const gateway = useLedgerGateway()
  const { tags, reload } = useLedgerData()
  const full = value.length >= MAX_TAGS_PER_TRANSACTION
  return (
    <View style={styles.page}>
      <Txt as="footnote" tone="sub">
        Tag junta lançamentos de um mesmo assunto, como uma viagem, sem mudar a categoria.
      </Txt>
      {tags.length > 0 && (
        <View style={styles.wrap}>
          {tags.map((tag) => {
            const on = value.includes(tag.id)
            return (
              <Chip
                key={tag.id}
                title={tag.name}
                icon={Tag}
                selected={on}
                onPress={() => {
                  if (!on && full) {
                    haptic.reject()
                    return
                  }
                  haptic.tick()
                  onChange(on ? value.filter((id) => id !== tag.id) : [...value, tag.id])
                }}
              />
            )
          })}
        </View>
      )}
      {full ? (
        <Txt as="footnote" tone="sub">
          {LEDGER_ERROR_MESSAGES.too_many_tags}
        </Txt>
      ) : (
        <CreateField
          label="Nova tag"
          example="Viagem"
          maxLength={TAG_NAME_MAX_LENGTH}
          onCreate={async (name) => {
            const created = await gateway.createTag(name)
            if (!created.ok) return LEDGER_ERROR_MESSAGES[created.error]
            reload()
            onChange([...value, created.value.id])
            return null
          }}
        />
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  page: { gap: 16 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 4 },
  option: {
    width: '25%',
    minHeight: 96,
    alignItems: 'center',
    gap: 6,
    paddingVertical: 8,
    paddingHorizontal: 2,
    borderRadius: 18,
  },
  on: { backgroundColor: 'rgba(255,255,255,0.14)' },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  create: { gap: 10 },
})
