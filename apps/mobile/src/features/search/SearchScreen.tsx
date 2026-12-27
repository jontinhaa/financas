/** Achar qualquer lançamento, no histórico inteiro, com o total do que apareceu. */
import { categoryLabel } from '@financas/app-data/ledger/domain/categoryTree.ts'
import { useLedgerData, useLedgerGateway } from '@financas/app-data/ledger/session/useLedger.ts'
import { formatBRL } from '@financas/app-data/lib/format.ts'
import { useLens, type LensCache } from '@financas/app-data/lens/session/useLens.ts'
import { useLoad } from '@financas/app-data/lib/useLoad.ts'
import {
  addDays,
  EMPTY_FILTER,
  isEmptyFilter,
  MIN_TRANSACTION_DATE,
  searchLedger,
  toLocalDate,
  type LedgerFilter,
} from '@financas/core'
import { useLocalSearchParams } from 'expo-router'
import { useCallback, useDeferredValue, useMemo, useState } from 'react'
import { StyleSheet, TextInput, View } from 'react-native'

import { color, space, type } from '../../theme/tokens.ts'
import { Button, Card } from '../../ui/blocks.tsx'
import { Chip, ChipRow } from '../../ui/Chip.tsx'
import { haptic } from '../../ui/haptics.ts'
import { Search, SlidersHorizontal, X } from '../../ui/icons.ts'
import { Press } from '../../ui/Press.tsx'
import { PushScreen } from '../../ui/PushScreen.tsx'
import { Segmented } from '../../ui/Segmented.tsx'
import { useSheet } from '../../ui/Sheet.tsx'
import { Skeleton } from '../../ui/Skeleton.tsx'
import { Txt } from '../../ui/Txt.tsx'
import { ACCOUNT_LOOKS } from '../accounts/looks.ts'
import { lookOf } from '../ledger/categoryLook.ts'
import { DayList } from '../ledger/DayList.tsx'
import { Failure } from '../session/Failure.tsx'
import { hasScreens, isExact, LensScreens } from './Lens.tsx'
import {
  PERIODS,
  periodRange,
  periodText,
  searchTotals,
  withChildren,
  type PeriodKey,
} from './filterText.ts'

interface Picked {
  kind: LedgerFilter['kind']
  accountIds: readonly string[]
  categoryIds: readonly (string | null)[]
  tagIds: readonly string[]
  period: PeriodKey
}

const NONE: Picked = { kind: 'all', accountIds: [], categoryIds: [], tagIds: [], period: 'all' }
/** Contas marcadas para frente também se acham. */
const FUTURE_DAYS = 800
const PAGE = 30

export function SearchScreen() {
  return (
    <PushScreen title="Buscar">
      <Body />
    </PushScreen>
  )
}

function Body() {
  const params = useLocalSearchParams<{ categoria?: string; periodo?: PeriodKey }>()
  const gateway = useLedgerGateway()
  const { accounts, categories, tags, status } = useLedgerData()
  const sheet = useSheet()
  const now = new Date()
  const today = toLocalDate(now)
  const [answers] = useState<LensCache>(() => new Map())
  const { text, setText, view, ask } = useLens(gateway, answers)
  const [limit, setLimit] = useState(PAGE)
  const [picked, setPicked] = useState<Picked>(() => ({
    ...NONE,
    ...(params.categoria !== undefined && {
      categoryIds: [params.categoria === 'nenhuma' ? null : params.categoria],
    }),
    ...(PERIODS.some((p) => p.value === params.periodo) && { period: params.periodo ?? 'all' }),
  }))
  // A digitação nunca espera a busca.
  const slowText = useDeferredValue(text)

  const load = useCallback(
    () => gateway.listTransactionsBetween(MIN_TRANSACTION_DATE, addDays(today, FUTURE_DAYS)),
    [gateway, today],
  )
  const { result, reload } = useLoad(`busca:${today}`, load)

  const names = useMemo(() => {
    const byId = <T extends { id: string }>(list: readonly T[], name: (item: T) => string) => {
      const map = new Map(list.map((item) => [item.id, name(item)]))
      return (id: string) => map.get(id) ?? ''
    }
    return {
      account: byId(accounts, (a) => a.name),
      category: byId(categories, (c) => categoryLabel(c, categories)),
      tag: byId(tags, (t) => t.name),
    }
  }, [accounts, categories, tags])

  const filter: LedgerFilter = useMemo(
    () => ({
      ...EMPTY_FILTER,
      text: slowText,
      kind: picked.kind,
      accountIds: picked.accountIds,
      categoryIds: withChildren(picked.categoryIds, categories),
      tagIds: picked.tagIds,
      ...periodRange(picked.period, new Date(), today),
    }),
    [slowText, picked, categories, today],
  )
  const empty = isEmptyFilter(filter)
  const rows = useMemo(
    () => (result?.ok === true && !empty ? searchLedger(result.value, filter, names) : []),
    [result, filter, names, empty],
  )

  const change = (part: Partial<Picked>) => {
    haptic.tick()
    setLimit(PAGE)
    setPicked((old) => ({ ...old, ...part }))
  }
  const openFilters = () => {
    sheet.open({
      title: 'Filtros',
      body: <Filters initial={picked} onChange={setPicked} />,
    })
  }
  const chips = [
    ...picked.accountIds.map((id) => ({
      key: id,
      title: names.account(id),
      clear: { accountIds: picked.accountIds.filter((x) => x !== id) },
    })),
    ...picked.categoryIds.map((id) => ({
      key: id ?? 'nenhuma',
      title: id === null ? 'Sem categoria' : names.category(id),
      clear: { categoryIds: picked.categoryIds.filter((x) => x !== id) },
    })),
    ...picked.tagIds.map((id) => ({
      key: id,
      title: names.tag(id),
      clear: { tagIds: picked.tagIds.filter((x) => x !== id) },
    })),
  ]
  const totals = searchTotals(rows)
  // A lista ainda é a da letra anterior: total velho ao lado da palavra nova é número errado.
  const behind = slowText !== text
  // Nada com essas palavras, mas há tela que responde: ela vem primeiro.
  const instead = !behind && !empty && result?.ok === true && rows.length === 0 && hasScreens(view)

  return (
    <View style={styles.all}>
      <View style={styles.bar}>
        <Search size={20} color={color.sub} />
        <TextInput
          autoFocus={params.categoria === undefined}
          value={text}
          onChangeText={(next) => {
            setText(next)
            setLimit(PAGE)
          }}
          placeholder="Nome, valor ou uma pergunta"
          accessibilityLabel="Buscar lançamentos e telas"
          placeholderTextColor={color.sub}
          selectionColor={color.link}
          cursorColor={color.link}
          returnKeyType="search"
          maxLength={300}
          autoCorrect={false}
          maxFontSizeMultiplier={1.35}
          style={styles.input}
        />
        {text !== '' && (
          <Press
            style={styles.clear}
            accessibilityLabel="Limpar a busca"
            onPress={() => {
              setText('')
            }}
          >
            <X size={18} color={color.sub} />
          </Press>
        )}
      </View>

      <ChipRow>
        <Chip title="Filtros" icon={SlidersHorizontal} onPress={openFilters} />
        {chips.map((chip) => (
          <Chip
            key={chip.key}
            title={chip.title}
            icon={X}
            selected
            label={`Tirar o filtro ${chip.title}`}
            onPress={() => {
              change(chip.clear)
            }}
          />
        ))}
        {PERIODS.filter((p) => p.value !== 'all').map((p) => (
          <Chip
            key={p.value}
            title={p.label}
            selected={picked.period === p.value}
            onPress={() => {
              change({ period: picked.period === p.value ? 'all' : p.value })
            }}
          />
        ))}
      </ChipRow>

      {(isExact(view) || instead) && <LensScreens view={view} onAsk={() => void ask()} />}

      {result === null || status === 'loading' ? (
        <View style={styles.gutter}>
          <Skeleton height={192} round={26} />
        </View>
      ) : !result.ok ? (
        <Failure error={result.error} onRetry={reload} />
      ) : empty ? (
        <Txt tone="sub" align="center" style={styles.hint}>
          Procura em todos os meses de uma vez. Dá para escrever um valor, como 32,50, ou perguntar
          “qual foi meu dia mais gastão?”.
        </Txt>
      ) : behind ? (
        <View
          style={styles.gutter}
          accessible
          accessibilityRole="progressbar"
          accessibilityLabel="Procurando"
        >
          <Txt as="subheadMedium" tone="sub" style={styles.totals}>
            Procurando…
          </Txt>
          <Skeleton height={192} round={26} />
        </View>
      ) : rows.length === 0 ? (
        hasScreens(view) ? (
          // Uma pergunta não acha lançamento, e a tela que responde está logo abaixo.
          <Txt as="subhead" tone="sub" style={styles.gutter}>
            Nenhum lançamento com essas palavras.
          </Txt>
        ) : (
          <View style={styles.gutter}>
            <Card>
              <Txt as="headline">Nenhum lançamento assim</Txt>
              <Txt tone="sub">Tente uma palavra só, ou tire um dos filtros.</Txt>
            </Card>
          </View>
        )
      ) : (
        <>
          <View style={styles.totals} accessible accessibilityLiveRegion="polite">
            <Txt as="subheadMedium" tone="sub">
              {totals.count === 1 ? '1 lançamento' : `${String(totals.count)} lançamentos`}
              {periodText(filter, rows.at(-1)?.occurredOn, today)}
            </Txt>
            <Txt as="title" tabular>
              {totals.outCents > 0 || totals.inCents === 0
                ? `${formatBRL(totals.outCents)} em gastos`
                : `${formatBRL(totals.inCents)} em entradas`}
            </Txt>
            {totals.outCents > 0 && totals.inCents > 0 && (
              <Txt as="footnote" tone="sub">
                E {formatBRL(totals.inCents)} em entradas
              </Txt>
            )}
          </View>
          <DayList rows={rows.slice(0, limit)} today={today} withTotals={false} />
          {rows.length > limit && (
            <View style={styles.more}>
              <Button
                title={`Mostrar mais ${String(Math.min(PAGE, rows.length - limit))}`}
                kind="quiet"
                onPress={() => {
                  setLimit((n) => n + PAGE)
                }}
              />
            </View>
          )}
        </>
      )}

      {!isExact(view) && !instead && <LensScreens view={view} onAsk={() => void ask()} />}
    </View>
  )
}

const KINDS: readonly { value: Picked['kind']; label: string }[] = [
  { value: 'all', label: 'Tudo' },
  { value: 'expense', label: 'Gastos' },
  { value: 'income', label: 'Receitas' },
  { value: 'transfer', label: 'Entre contas' },
]

function toggled<T>(list: readonly T[], item: T): T[] {
  return list.includes(item) ? list.filter((x) => x !== item) : [...list, item]
}

/** Vale na hora, atrás da folha: não tem "Aplicar" para esquecer. */
function Filters({ initial, onChange }: { initial: Picked; onChange: (next: Picked) => void }) {
  const { accounts, categories, tags } = useLedgerData()
  const { close } = useSheet()
  const [picked, setPicked] = useState(initial)
  const change = (part: Partial<Picked>) => {
    haptic.tick()
    const next = { ...picked, ...part }
    setPicked(next)
    onChange(next)
  }
  return (
    <View style={styles.filters}>
      <Segmented
        label="Tipo"
        options={KINDS}
        value={picked.kind}
        onChange={(kind) => {
          change({ kind })
        }}
      />
      <Txt as="headline">Período</Txt>
      <View style={styles.wrap}>
        {PERIODS.map((p) => (
          <Chip
            key={p.value}
            title={p.label}
            selected={picked.period === p.value}
            onPress={() => {
              change({ period: p.value })
            }}
          />
        ))}
      </View>
      <Txt as="headline">Contas</Txt>
      <View style={styles.wrap}>
        {accounts.map((a) => (
          <Chip
            key={a.id}
            title={a.name}
            icon={ACCOUNT_LOOKS[a.kind].icon}
            tint={ACCOUNT_LOOKS[a.kind].tint}
            selected={picked.accountIds.includes(a.id)}
            onPress={() => {
              change({ accountIds: toggled(picked.accountIds, a.id) })
            }}
          />
        ))}
      </View>
      <Txt as="headline">Categorias</Txt>
      <View style={styles.wrap}>
        {[null, ...categories.filter((c) => c.parentId === null)].map((c) => {
          const look = lookOf(c)
          const id = c?.id ?? null
          return (
            <Chip
              key={id ?? 'nenhuma'}
              title={c?.name ?? 'Sem categoria'}
              icon={look.icon}
              tint={look.tint}
              selected={picked.categoryIds.includes(id)}
              onPress={() => {
                change({ categoryIds: toggled(picked.categoryIds, id) })
              }}
            />
          )
        })}
      </View>
      {tags.length > 0 && (
        <>
          <Txt as="headline">Tags</Txt>
          <View style={styles.wrap}>
            {tags.map((t) => (
              <Chip
                key={t.id}
                title={t.name}
                selected={picked.tagIds.includes(t.id)}
                onPress={() => {
                  change({ tagIds: toggled(picked.tagIds, t.id) })
                }}
              />
            ))}
          </View>
        </>
      )}
      <View style={styles.actions}>
        <Button title="Ver os lançamentos" onPress={close} />
        <Button
          title="Limpar tudo"
          kind="quiet"
          onPress={() => {
            change(NONE)
          }}
        />
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  all: { gap: 14 },
  gutter: { paddingHorizontal: space.gutter },
  bar: {
    marginHorizontal: space.gutter,
    minHeight: 52,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingLeft: 16,
    borderRadius: 26,
    backgroundColor: color.muted,
  },
  input: { ...type.body, lineHeight: undefined, flex: 1, minHeight: 52, color: color.ink },
  clear: { width: 48, height: 52, alignItems: 'center', justifyContent: 'center' },
  hint: { paddingHorizontal: 32, paddingTop: 24 },
  totals: { paddingHorizontal: space.gutter, paddingTop: 8, gap: 2 },
  more: { paddingHorizontal: space.gutter },
  filters: { gap: 12 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  actions: { gap: 8, marginTop: 8 },
})
