/** Separar ou tirar: uma anotação que protege o valor no "livre por dia" e na conta dos planos. */
import { useLedgerGateway } from '@financas/app-data/ledger/session/useLedger.ts'
import { formatBRL } from '@financas/app-data/lib/format.ts'
import type { PlanItem } from '@financas/app-data/plans/session/loadPlans.ts'
import { toLocalDate } from '@financas/core'
import { useState } from 'react'
import { StyleSheet, View } from 'react-native'

import { space } from '../../theme/tokens.ts'
import { Button } from '../../ui/blocks.tsx'
import { Chip, ChipRow } from '../../ui/Chip.tsx'
import { AmountDisplay, Keypad } from '../../ui/Keypad.tsx'
import { useSheet, useUnsaved } from '../../ui/Sheet.tsx'
import { useToast } from '../../ui/Toast.tsx'
import { Txt } from '../../ui/Txt.tsx'
import { usePlanActions } from './usePlanActions.ts'

export function DepositForm({ item, kind }: { item: PlanItem; kind: 'add' | 'take' }) {
  const gateway = useLedgerGateway()
  const { close } = useSheet()
  const toast = useToast()
  const { once, saving } = usePlanActions()
  /** Uma por folha aberta: tocar duas vezes não separa dobrado. */
  const [id] = useState(() => crypto.randomUUID())
  const [cents, setCents] = useState(0)
  const [problem, setProblem] = useState<string | null>(null)
  useUnsaved(cents)
  const { contribution } = item.evaluation
  const deposited = item.input.depositedCents
  const quick =
    kind === 'take'
      ? [{ name: 'Tudo', cents: deposited }]
      : [
          { name: 'O combinado', cents: contribution?.chosenCents ?? 0 },
          { name: 'O que dá hoje', cents: contribution?.setAsideNowCents ?? 0 },
        ].filter((q) => q.cents > 0)

  const submit = async () => {
    if (cents === 0) {
      setProblem('Digite o valor.')
      return
    }
    if (kind === 'take' && cents > deposited) {
      setProblem(`Só há ${formatBRL(deposited)} separados.`)
      return
    }
    const error = await once(() =>
      gateway.addPlanDeposit({
        id,
        wishId: item.wish.id,
        amountCents: kind === 'add' ? cents : -cents,
        happenedOn: toLocalDate(new Date()),
      }),
    )
    if (error !== null) {
      setProblem(error)
      return
    }
    close()
    toast({
      text:
        kind === 'add'
          ? `${formatBRL(cents)} separados para ${item.wish.title}.`
          : `${formatBRL(cents)} voltaram a ficar livres.`,
      undo: () => void gateway.deletePlanDeposit(id),
    })
  }

  return (
    <View style={styles.form}>
      <AmountDisplay cents={cents} />
      {quick.length > 0 && (
        <ChipRow>
          {quick.map((q) => (
            <Chip
              key={q.name}
              title={`${q.name}: ${formatBRL(q.cents)}`}
              onPress={() => {
                setProblem(null)
                setCents(q.cents)
              }}
            />
          ))}
        </ChipRow>
      )}
      <View style={styles.keypad}>
        <Keypad
          cents={cents}
          onChange={(next) => {
            setProblem(null)
            setCents(next)
          }}
        />
      </View>
      <View style={styles.footer}>
        <Txt
          as="footnote"
          tone={problem === null ? 'sub' : 'expenseText'}
          align="center"
          {...(problem !== null && { accessibilityLiveRegion: 'assertive' as const })}
        >
          {problem ??
            (kind === 'add'
              ? 'É só uma anotação: o app não move dinheiro.'
              : 'O valor volta para o seu livre por dia.')}
        </Txt>
        <Button
          title={saving ? 'Salvando…' : kind === 'add' ? 'Separar' : 'Tirar'}
          disabled={saving}
          onPress={() => void submit()}
        />
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  form: { gap: 12, flexShrink: 1 },
  keypad: { paddingHorizontal: space.gutter },
  footer: { gap: 10, paddingHorizontal: space.gutter },
})
