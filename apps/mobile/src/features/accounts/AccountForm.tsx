import { LEDGER_ERROR_MESSAGES } from '@financas/app-data/ledger/domain/errors.ts'
import { accountFormSchema } from '@financas/app-data/ledger/domain/schemas.ts'
import type { Account } from '@financas/app-data/ledger/domain/types.ts'
import { useLedgerData, useLedgerGateway } from '@financas/app-data/ledger/session/useLedger.ts'
import { fieldErrors } from '@financas/app-data/lib/fieldErrors.ts'
import { centsToInput } from '@financas/app-data/lib/format.ts'
import { ACCOUNT_KINDS, ACCOUNT_NAME_MAX_LENGTH, type AccountKind } from '@financas/core'
import { useRef, useState } from 'react'
import { ScrollView, StyleSheet, View } from 'react-native'

import { Button, LinkButton } from '../../ui/blocks.tsx'
import { Chip } from '../../ui/Chip.tsx'
import { Field } from '../../ui/Field.tsx'
import { haptic } from '../../ui/haptics.ts'
import { MoneyField } from '../../ui/MoneyField.tsx'
import { useSheet, useUnsaved } from '../../ui/Sheet.tsx'
import { useToast } from '../../ui/Toast.tsx'
import { Txt } from '../../ui/Txt.tsx'
import { ACCOUNT_LOOKS } from './looks.ts'

export function AccountForm({
  editing,
  onArchived,
}: {
  editing?: Account
  /** Arquivou ou excluiu: a tela da conta não tem mais o que mostrar. */
  onArchived?: () => void
}) {
  const gateway = useLedgerGateway()
  const { reload } = useLedgerData()
  const { close } = useSheet()
  const toast = useToast()
  const [name, setName] = useState(editing?.name ?? '')
  const [kind, setKind] = useState<AccountKind>(editing?.kind ?? 'checking')
  const [opening, setOpening] = useState(Math.abs(editing?.openingBalanceCents ?? 0))
  const [negative, setNegative] = useState((editing?.openingBalanceCents ?? 0) < 0)
  const [closingDay, setClosingDay] = useState(editing?.card?.closingDay ?? null)
  const [dueDay, setDueDay] = useState(editing?.card?.dueDay ?? null)
  const [limit, setLimit] = useState(editing?.card?.limitCents ?? 0)
  const [errors, setErrors] = useState<Record<string, string>>({})
  useUnsaved([name, kind, opening, negative, closingDay, dueDay, limit])
  const [saving, setSaving] = useState(false)
  const busy = useRef(false)
  const isCard = kind === 'credit_card'

  const run = async (
    action: () => Promise<{ ok: true } | { ok: false; error: keyof typeof LEDGER_ERROR_MESSAGES }>,
    done: string,
  ) => {
    if (busy.current) return false
    busy.current = true
    setSaving(true)
    const result = await action()
    busy.current = false
    setSaving(false)
    if (!result.ok) {
      haptic.reject()
      setErrors({ form: LEDGER_ERROR_MESSAGES[result.error] })
      return false
    }
    haptic.done()
    reload()
    close()
    toast({ text: done })
    return true
  }

  const submit = () => {
    const parsed = accountFormSchema.safeParse({
      name,
      kind,
      openingBalance: centsToInput(negative && !isCard ? -opening : opening),
      closingDay: closingDay === null ? '' : String(closingDay),
      dueDay: dueDay === null ? '' : String(dueDay),
      limit: limit === 0 ? '' : centsToInput(limit),
    })
    if (!parsed.success) {
      haptic.reject()
      setErrors(fieldErrors(parsed.error))
      return
    }
    setErrors({})
    const input = parsed.data
    void run(
      () =>
        editing === undefined
          ? gateway.createAccount(input)
          : gateway.updateAccount(editing.id, input),
      editing === undefined ? `${input.name} cadastrada.` : 'Conta salva.',
    )
  }

  return (
    <View style={styles.form}>
      <Field
        label="Nome"
        value={name}
        maxLength={ACCOUNT_NAME_MAX_LENGTH}
        placeholder={isCard ? 'Ex.: Cartão do banco' : 'Ex.: Conta do banco'}
        error={errors.name}
        onChangeText={setName}
      />
      <View style={styles.block}>
        <Txt as="subheadMedium" tone="sub">
          Tipo
        </Txt>
        <View style={styles.wrap}>
          {ACCOUNT_KINDS.map((k) => (
            <Chip
              key={k}
              title={ACCOUNT_LOOKS[k].name}
              icon={ACCOUNT_LOOKS[k].icon}
              tint={ACCOUNT_LOOKS[k].tint}
              selected={k === kind}
              onPress={() => {
                haptic.tick()
                setKind(k)
              }}
            />
          ))}
        </View>
      </View>
      <MoneyField
        label={isCard ? 'Fatura em aberto antes do app' : 'Saldo antes do app'}
        cents={opening}
        error={errors.openingBalance}
        onChange={setOpening}
      />
      {!isCard && opening > 0 && (
        <View style={styles.wrap}>
          <Chip
            title="Estava negativa"
            selected={negative}
            onPress={() => {
              setNegative(!negative)
            }}
          />
        </View>
      )}
      <Txt as="footnote" tone="sub">
        {isCard
          ? 'Quanto você já devia no cartão quando começou a lançar por aqui.'
          : 'Quanto havia na conta quando você começou a lançar por aqui. O app soma daí em diante.'}
      </Txt>
      {isCard && (
        <>
          <DayChoice
            label="Dia em que a fatura fecha"
            value={closingDay}
            error={errors.closingDay}
            onChange={setClosingDay}
          />
          <DayChoice
            label="Dia em que a fatura vence"
            value={dueDay}
            error={errors.dueDay}
            onChange={setDueDay}
          />
          <MoneyField
            label="Limite (opcional)"
            cents={limit}
            error={errors.limit}
            onChange={setLimit}
          />
        </>
      )}
      {errors.form !== undefined && (
        <Txt as="footnote" tone="expenseText" accessibilityLiveRegion="assertive">
          {errors.form}
        </Txt>
      )}
      <Button
        title={saving ? 'Salvando…' : editing === undefined ? 'Cadastrar' : 'Salvar'}
        disabled={saving}
        onPress={submit}
      />
      {editing !== undefined && (
        <LinkButton
          title={editing.archivedAt === null ? 'Arquivar conta' : 'Trazer de volta'}
          onPress={() => {
            const archive = editing.archivedAt === null
            void run(
              () => gateway.setAccountArchived(editing.id, archive),
              archive ? `${editing.name} arquivada. O histórico fica.` : `${editing.name} voltou.`,
            ).then((done) => {
              if (done && archive) onArchived?.()
            })
          }}
        />
      )}
    </View>
  )
}

const DAYS = Array.from({ length: 31 }, (_, i) => i + 1)
const DAY_WIDTH = 56

function DayChoice({
  label,
  value,
  error,
  onChange,
}: {
  label: string
  value: number | null
  error?: string | undefined
  onChange: (day: number) => void
}) {
  return (
    <View style={styles.block}>
      <Txt as="subheadMedium" tone="sub">
        {label}
      </Txt>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentOffset={{ x: Math.max(0, ((value ?? 1) - 3) * DAY_WIDTH), y: 0 }}
        contentContainerStyle={styles.days}
      >
        {DAYS.map((day) => (
          <Chip
            key={day}
            title={String(day)}
            label={`Dia ${String(day)}`}
            selected={day === value}
            onPress={() => {
              haptic.tick()
              onChange(day)
            }}
          />
        ))}
      </ScrollView>
      {error !== undefined && (
        <Txt as="footnote" tone="expenseText">
          {error}
        </Txt>
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  form: { gap: 16 },
  block: { gap: 8 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  days: { gap: 6 },
})
