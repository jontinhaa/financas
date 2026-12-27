import {
  lostMoney,
  monthOf,
  payoffPlan,
  shiftMonth,
  toLocalDate,
  type FeeKind,
  type LostMoney,
  type PayoffPlan,
} from '@financas/core'
import { useCallback, useEffect, useId, useRef, useState } from 'react'

import { FormField } from '../../../components/form-field.tsx'
import { MoneyInput } from '../../../components/money-input.tsx'
import { Button } from '../../../components/ui/button.tsx'
import { Card, CardContent, CardHeader } from '../../../components/ui/card.tsx'
import { Input } from '../../../components/ui/input.tsx'
import { formatBRL, formatMonth } from '@financas/app-data/lib/format.ts'
import { formValues, useSubmitForm } from '../../../lib/form.ts'
import { useLoad } from '@financas/app-data/lib/useLoad.ts'
import { PATHS } from '@financas/app-data/auth/domain/authStep.ts'
import type { LedgerErrorCode } from '@financas/app-data/ledger/domain/errors.ts'
import { useLedgerGateway } from '@financas/app-data/ledger/session/useLedger.ts'
import { BackLink } from '../../ledger/ui/BackLink.tsx'
import { LedgerError } from '../../ledger/ui/LedgerError.tsx'
import { LedgerGate } from '../../ledger/ui/LedgerGate.tsx'
import { PageHeader } from '../../ledger/ui/PageHeader.tsx'
import {
  MAX_DEBTS,
  payoffFormSchema,
  type PayoffForm,
} from '@financas/app-data/recurring/domain/schemas.ts'

const KIND_LABEL: Record<FeeKind, string> = {
  interest: 'Juros',
  fine: 'Multa',
  iof: 'IOF',
  fee: 'Tarifa',
  annual_fee: 'Anuidade',
  charges: 'Encargos',
}

/** Uma frase de ação, pela ordem do que mais dá para recuperar. */
const ACTION_BY_KIND: Partial<Record<FeeKind, string>> = {
  annual_fee: 'Vale pedir isenção da anuidade no app do banco.',
  fee: 'Tarifa de pacote dá pra trocar por um pacote mais barato, ou pela conta gratuita.',
  fine: 'Vale pedir estorno da multa no app do banco, principalmente se foi a primeira vez.',
}
const ACTION_ORDER: readonly FeeKind[] = ['annual_fee', 'fee', 'fine']

/**
 * Raio-X do dinheiro perdido (ADR 0027): juros, IOF, multa, tarifa e
 * anuidade somados no mês e no ano, e o plano para sair das dívidas.
 */
export function XrayPage() {
  return (
    <div className="flex flex-col gap-4">
      <BackLink to={PATHS.home} label="Início" />
      <PageHeader
        title="Raio-X do dinheiro perdido"
        description="O que foi embora sem levar nada em troca: juros, IOF, multa, tarifa e anuidade."
      />
      <LedgerGate>
        <Lost />
        <Payoff />
      </LedgerGate>
    </div>
  )
}

function Lost() {
  const gateway = useLedgerGateway()
  const today = toLocalDate(new Date())
  const year = today.slice(0, 4)
  const month = monthOf(today)
  const [period, setPeriod] = useState<'month' | 'year'>('year')
  const titleId = useId()

  // O ano é lido de novo dentro: a virada do ano recarrega ao abrir a tela.
  const load = useCallback(() => {
    const current = Number(toLocalDate(new Date()).slice(0, 4))
    return gateway.listTransactionsBetween(
      `${String(current)}-01-01`,
      `${String(current + 1)}-01-01`,
    )
  }, [gateway])
  const { result } = useLoad(`xray-${year}`, load)

  // No "Este mês", a soma por tipo e a dica olham só o mês.
  const rows =
    result?.ok === true
      ? result.value
          .filter((t) => period === 'year' || t.occurredOn.startsWith(month))
          .map((t) => ({
            id: t.id,
            occurredOn: t.occurredOn,
            amountCents: t.amountCents,
            description: t.description,
            transferId: t.transferId,
          }))
      : null
  const lost: LostMoney | null = rows === null ? null : lostMoney(rows, { year, month })

  return (
    <Card aria-labelledby={titleId}>
      <CardHeader className="gap-3 pb-2">
        <h2 id={titleId} className="text-lg font-semibold tracking-tight">
          Quanto foi embora
        </h2>
        <div className="flex gap-2" role="group" aria-label="Período">
          <Button
            type="button"
            size="sm"
            variant={period === 'month' ? 'default' : 'outline'}
            aria-pressed={period === 'month'}
            onClick={() => {
              setPeriod('month')
            }}
          >
            Este mês
          </Button>
          <Button
            type="button"
            size="sm"
            variant={period === 'year' ? 'default' : 'outline'}
            aria-pressed={period === 'year'}
            onClick={() => {
              setPeriod('year')
            }}
          >
            Este ano
          </Button>
        </div>
      </CardHeader>
      <CardContent>
        {/* Sempre montada: trocar o período anuncia o novo total. */}
        <div aria-live="polite" className="flex flex-col gap-4">
          {result === null ? (
            <p role="status" className="text-sm text-muted-foreground">
              Carregando…
            </p>
          ) : !result.ok ? (
            <LedgerError code={result.error} />
          ) : lost === null ? null : (
            <LostSummary lost={lost} label={period === 'year' ? year : formatMonth(month)} />
          )}
        </div>
      </CardContent>
    </Card>
  )
}

/** `lost` já vem só com os lançamentos do período: o total do ano é o do período. */
function LostSummary({ lost, label }: { lost: LostMoney; label: string }) {
  const total = lost.yearCents
  if (total === 0) {
    return (
      <p className="text-sm">
        Nenhum juro, multa ou tarifa em {label} até agora. Quando aparecer, eu somo aqui.
      </p>
    )
  }
  const tip = ACTION_ORDER.find((k) => lost.byKind.some((b) => b.kind === k))
  return (
    <>
      <div>
        <p className="text-2xl font-semibold tabular-nums">
          {formatBRL(total)} foram embora em {label}
        </p>
        <p className="text-sm text-muted-foreground">entre juros, IOF, multa, tarifa e anuidade</p>
      </div>
      <ul className="flex flex-col divide-y border-y">
        {lost.byKind.map((k) => (
          <li key={k.kind} className="flex items-baseline justify-between gap-4 py-2 text-sm">
            <span>{KIND_LABEL[k.kind]}</span>
            <span className="tabular-nums">
              {formatBRL(k.cents)} · {k.count} {k.count === 1 ? 'cobrança' : 'cobranças'}
            </span>
          </li>
        ))}
      </ul>
      {tip !== undefined && <p className="text-sm">{ACTION_BY_KIND[tip]}</p>}
    </>
  )
}

function Payoff() {
  const [open, setOpen] = useState(false)
  const [count, setCount] = useState(1)
  const [plan, setPlan] = useState<{ form: PayoffForm; result: PayoffPlan } | null>(null)
  const titleId = useId()
  const formRef = useRef<HTMLFormElement>(null)
  const form = useSubmitForm<ReturnType<typeof payoffFormSchema>, LedgerErrorCode>(
    payoffFormSchema(count),
    (v) => {
      setPlan({
        form: v,
        result: payoffPlan(v.debts, { monthlyPaymentCents: v.monthlyPaymentCents }),
      })
      return Promise.resolve({ ok: true })
    },
    formRef,
  )

  // Ao abrir o plano e ao adicionar uma dívida, o foco vai para o campo novo:
  // o botão tocado some, e quem usa teclado não pode cair no começo da página.
  useEffect(() => {
    if (!open) return
    formRef.current
      ?.querySelector<HTMLInputElement>(`[name="balance${String(count - 1)}"]`)
      ?.focus()
  }, [open, count])

  return (
    <Card aria-labelledby={titleId}>
      <CardHeader className="pb-2">
        <h2 id={titleId} className="text-lg font-semibold tracking-tight">
          Plano para sair
        </h2>
        <p className="text-sm text-muted-foreground">
          Começando pela dívida de juros mais altos, em quanto tempo tudo acaba. Nada daqui é
          gravado.
        </p>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {!open ? (
          <div>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setOpen(true)
              }}
            >
              Montar plano
            </Button>
          </div>
        ) : (
          <form
            ref={formRef}
            noValidate
            className="flex flex-col gap-4"
            onSubmit={(e) => {
              e.preventDefault()
              void form.submit(formValues(e.currentTarget))
            }}
          >
            {Array.from({ length: count }, (_, i) => (
              <fieldset key={i} className="grid gap-4 sm:grid-cols-2">
                <legend className="mb-2 text-sm font-medium">Dívida {i + 1}</legend>
                <FormField label="Quanto você deve" error={form.errors[`balance${String(i)}`]}>
                  {(control) => (
                    <MoneyInput {...control} name={`balance${String(i)}`} placeholder="0,00" />
                  )}
                </FormField>
                <FormField
                  label="Juros ao mês (%)"
                  hint="O rotativo costuma passar de 10% ao mês; o número certo está na fatura."
                  error={form.errors[`rate${String(i)}`]}
                >
                  {(control) => (
                    <Input
                      {...control}
                      name={`rate${String(i)}`}
                      inputMode="decimal"
                      autoComplete="off"
                      placeholder="12,99"
                    />
                  )}
                </FormField>
              </fieldset>
            ))}
            {count < MAX_DEBTS && (
              <div>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setCount((c) => Math.min(MAX_DEBTS, c + 1))
                  }}
                >
                  Adicionar outra dívida
                </Button>
              </div>
            )}
            <FormField label="Quanto dá pra pagar por mês" error={form.errors.payment}>
              {(control) => <MoneyInput {...control} name="payment" placeholder="0,00" />}
            </FormField>
            <div>
              <Button type="submit">Calcular</Button>
            </div>
          </form>
        )}
        <div aria-live="polite">
          {plan !== null && (
            <PlanResult plan={plan.result} paymentCents={plan.form.monthlyPaymentCents} />
          )}
        </div>
      </CardContent>
    </Card>
  )
}

function PlanResult({ plan, paymentCents }: { plan: PayoffPlan; paymentCents: number }) {
  const payment = formatBRL(paymentCents)
  if (plan.reason === 'too_long') {
    return (
      <p className="text-sm">
        Com {payment} por mês, a dívida levaria mais de 50 anos para acabar. Tente uma parcela maior
        ou peça ao banco para parcelar.
      </p>
    )
  }
  if (!plan.feasible || plan.months === null) {
    const interest = formatBRL(plan.firstMonthInterestCents)
    return (
      <p className="text-sm">
        Com {payment} por mês, os juros de {interest} ganham da parcela e a dívida não acaba. Tente
        mais de {interest} por mês ou peça ao banco para parcelar.
      </p>
    )
  }
  const end = formatMonth(shiftMonth(monthOf(toLocalDate(new Date())), plan.months))
  return (
    <p className="text-sm">
      Pagando {payment} por mês, começando pela dívida mais cara, tudo acaba em cerca de{' '}
      {plan.months} {plan.months === 1 ? 'mês' : 'meses'}, lá por {end}. Juros no caminho:{' '}
      {formatBRL(plan.interestCents)}. Isso só vale se não entrar compra nova no rotativo.
    </p>
  )
}
