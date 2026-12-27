/**
 * Plano para sair das dívidas (ADR 0027): a de juros mais altos primeiro. O app não
 * sabe a taxa de ninguém, então a pessoa digita, e nada daqui é gravado.
 */
import {
  MAX_DEBTS,
  payoffFormSchema,
  type PayoffForm,
} from '@financas/app-data/recurring/domain/schemas.ts'
import { fieldErrors } from '@financas/app-data/lib/fieldErrors.ts'
import { centsToInput, formatBRL, formatMonth } from '@financas/app-data/lib/format.ts'
import { useBalances, useLedgerData } from '@financas/app-data/ledger/session/useLedger.ts'
import {
  monthOf,
  payoffOptions,
  payoffPlan,
  shiftMonth,
  sumCents,
  toLocalDate,
  type PayoffPlan,
} from '@financas/core'
import { useState } from 'react'
import { AccessibilityInfo, Keyboard, StyleSheet, View } from 'react-native'

import { color, space } from '../../theme/tokens.ts'
import { Button, Card, CompareBar, LinkButton, Section } from '../../ui/blocks.tsx'
import { Field } from '../../ui/Field.tsx'
import { haptic } from '../../ui/haptics.ts'
import { MoneyField } from '../../ui/MoneyField.tsx'
import { PushScreen, useScrollToEnd } from '../../ui/PushScreen.tsx'
import { Txt } from '../../ui/Txt.tsx'
import { useLargeText } from '../../ui/useLargeText.ts'
import { splitSavings } from '../accounts/splitSavings.ts'

interface Draft {
  id: number
  balance: number
  rate: string
}

export function DebtsScreen() {
  const large = useLargeText()
  const [debts, setDebts] = useState<readonly Draft[]>([{ id: 0, balance: 0, rate: '' }])
  const [payment, setPayment] = useState(0)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [plan, setPlan] = useState<{ form: PayoffForm; result: PayoffPlan } | null>(null)

  /** Mexeu num número: o resultado de antes não vale mais. */
  const edit = (id: number, change: Partial<Draft>) => {
    setPlan(null)
    setDebts((list) => list.map((d) => (d.id === id ? { ...d, ...change } : d)))
  }
  const calculate = () => {
    const values: Record<string, string> = { payment: payment === 0 ? '' : centsToInput(payment) }
    for (const [i, debt] of debts.entries()) {
      values[`balance${String(i)}`] = debt.balance === 0 ? '' : centsToInput(debt.balance)
      values[`rate${String(i)}`] = debt.rate
    }
    const parsed = payoffFormSchema(debts.length).safeParse(values)
    if (!parsed.success) {
      haptic.reject()
      setErrors(fieldErrors(parsed.error))
      return
    }
    setErrors({})
    Keyboard.dismiss()
    const form = parsed.data
    const result = payoffPlan(form.debts, { monthlyPaymentCents: form.monthlyPaymentCents })
    setPlan({ form, result })
    AccessibilityInfo.announceForAccessibility(headline(result).title)
  }

  return (
    <PushScreen title="Sair das dívidas">
      <Section first>
        <Txt tone="sub">
          Diga quanto deve e os juros de cada dívida. O plano começa pela mais cara e diz quando
          tudo acaba. Nada daqui é guardado.
        </Txt>
      </Section>
      {debts.map((debt, i) => (
        <Section key={debt.id} title={debts.length === 1 ? 'A dívida' : `Dívida ${String(i + 1)}`}>
          <View style={styles.form}>
            {/* As duas metades da mesma dívida; com letra grande, uma embaixo da outra. */}
            <View style={large ? styles.stack : styles.pair}>
              <View style={!large && styles.half}>
                <MoneyField
                  label="Quanto você deve"
                  cents={debt.balance}
                  error={errors[`balance${String(i)}`]}
                  onChange={(balance) => {
                    edit(debt.id, { balance })
                  }}
                />
              </View>
              <View style={!large && styles.half}>
                <Field
                  label="Juros ao mês, em %"
                  value={debt.rate}
                  placeholder="12,99"
                  inputMode="decimal"
                  error={errors[`rate${String(i)}`]}
                  onChangeText={(rate) => {
                    edit(debt.id, { rate })
                  }}
                />
              </View>
            </View>
            {i === 0 && (
              <Txt as="footnote" tone="sub">
                O número certo está na fatura ou no contrato. O rotativo do cartão costuma passar de
                10% ao mês.
              </Txt>
            )}
            {debts.length > 1 && (
              <LinkButton
                danger
                title={`Tirar a dívida ${String(i + 1)}`}
                onPress={() => {
                  setPlan(null)
                  setErrors({})
                  setDebts((list) => list.filter((d) => d.id !== debt.id))
                }}
              />
            )}
          </View>
        </Section>
      ))}
      {debts.length < MAX_DEBTS && (
        <Section>
          <Button
            kind="quiet"
            title="Somar outra dívida"
            onPress={() => {
              setPlan(null)
              setDebts((list) => [
                ...list,
                { id: Math.max(...list.map((d) => d.id)) + 1, balance: 0, rate: '' },
              ])
            }}
          />
        </Section>
      )}
      <Section title="O que cabe por mês">
        <View style={styles.form}>
          <MoneyField
            label="Quanto dá para pagar, no total"
            cents={payment}
            error={errors.payment}
            onChange={(cents) => {
              setPlan(null)
              setPayment(cents)
            }}
          />
          <Button title="Calcular" onPress={calculate} />
        </View>
      </Section>
      {plan !== null && <Result form={plan.form} plan={plan.result} />}
    </PushScreen>
  )
}

const monthsText = (months: number) => (months === 1 ? '1 mês' : `${String(months)} meses`)

function headline(plan: PayoffPlan): { title: string; good: boolean } {
  if (plan.reason === 'too_long') return { title: 'Levaria mais de 50 anos', good: false }
  if (!plan.feasible || plan.months === null)
    return { title: 'Assim a dívida não acaba', good: false }
  return { title: `Acaba em cerca de ${monthsText(plan.months)}`, good: true }
}

function Result({ form, plan }: { form: PayoffForm; plan: PayoffPlan }) {
  const { title, good } = headline(plan)
  const toEnd = useScrollToEnd()
  const payment = formatBRL(form.monthlyPaymentCents)
  const debt = form.debts.reduce((sum, d) => sum + d.balanceCents, 0)
  const first = plan.order[0]
  const interest = formatBRL(plan.firstMonthInterestCents)
  const biggest = Math.max(debt, plan.interestCents)
  return (
    <Section title="O plano">
      <View onLayout={toEnd}>
        <Card style={styles.result}>
          {/* Sem verde: acabar é bom, mas o que custa vem na mesma frase. */}
          <Txt as="statement" tone={good ? 'ink' : 'warning'}>
            {title}
            {good && ` e custa ${formatBRL(sumCents([debt, plan.interestCents]))}`}
          </Txt>
          {good && plan.months !== null ? (
            <>
              <Txt as="subhead" tone="sub">
                Pagando {payment} por mês, lá por{' '}
                {formatMonth(shiftMonth(monthOf(toLocalDate(new Date())), plan.months))}.
                {form.debts.length > 1 && first !== undefined
                  ? ` Comece pela dívida ${String(Number(first) + 1)}, a de juros mais altos, e passe para a próxima quando ela acabar.`
                  : ''}
              </Txt>
              <CompareBar
                label="Você deve hoje"
                value={formatBRL(debt)}
                share={debt / biggest}
                tint={color.ink}
              />
              <CompareBar
                label="Juros no caminho"
                value={formatBRL(plan.interestCents)}
                share={plan.interestCents / biggest}
                tint={color.warning}
              />
              <Options form={form} />
              <Txt as="footnote" tone="sub">
                Só vale sem compra nova no rotativo. Se o banco exigir um mínimo em cada dívida, a
                conta muda um pouco.
              </Txt>
            </>
          ) : (
            <Txt as="subhead" tone="sub">
              {plan.reason === 'too_long'
                ? `Com ${payment} por mês, quase tudo vira juros. Tente uma parcela maior ou peça ao banco para parcelar.`
                : `Os juros do primeiro mês são ${interest}, mais do que os ${payment} que você pagaria. Tente mais que isso ou peça ao banco para parcelar.`}
            </Txt>
          )}
        </Card>
      </View>
    </Section>
  )
}

/** O mesmo plano com mais dinheiro. Só a conta: quem decide é a pessoa. */
function Options({ form }: { form: PayoffForm }) {
  const { accounts } = useLedgerData()
  const balances = useBalances()
  const savings =
    balances.status === 'ready'
      ? splitSavings(
          accounts.filter((a) => a.archivedAt === null),
          balances.byAccount,
        ).savedCents
      : 0
  const options = payoffOptions(form.debts, {
    monthlyPaymentCents: form.monthlyPaymentCents,
    savingsCents: savings,
  })
  if (options.length === 0) return null
  return (
    <View style={styles.options}>
      <Txt as="headline">Se fosse diferente</Txt>
      {options.map((o) => (
        <View key={o.kind} accessible>
          <Txt as="subheadMedium">
            {o.kind === 'more'
              ? `Pagando ${formatBRL(o.cents)} por mês`
              : `Usando ${formatBRL(o.cents)} do que está guardado`}
          </Txt>
          <Txt as="subhead" tone="sub">
            {o.months === 0 ? 'Acaba agora' : `Acaba em ${monthsText(o.months)}`}, com{' '}
            {formatBRL(o.savedCents)} a menos de juros.
            {o.kind === 'savings' && ` Sobrariam ${formatBRL(savings - o.cents)} guardados.`}
          </Txt>
        </View>
      ))}
    </View>
  )
}

const styles = StyleSheet.create({
  form: { gap: 16, paddingTop: space.gap / 2 },
  stack: { gap: 16 },
  pair: { flexDirection: 'row', gap: 12 },
  half: { flex: 1 },
  result: { gap: 10, paddingTop: 20 },
  options: { gap: 10, marginTop: 8 },
})
