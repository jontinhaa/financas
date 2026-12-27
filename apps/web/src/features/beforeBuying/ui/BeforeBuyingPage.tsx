import {
  compareCashOffer,
  isWishOpen,
  PLANNER,
  renderCashOffer,
  renderSimulation,
  shortMonth,
  sumCents,
  toLocalDate,
  wishScoreboard,
  type Cents,
  type LocalDate,
  type Simulation,
  type WishStatus,
} from '@financas/core'
import { useCallback, useEffect, useId, useRef, useState, type RefObject } from 'react'
import { Link } from 'react-router'

import { FormField } from '../../../components/form-field.tsx'
import { MoneyInput } from '../../../components/money-input.tsx'
import { Alert } from '../../../components/ui/alert.tsx'
import { Button } from '../../../components/ui/button.tsx'
import { Card, CardContent, CardHeader } from '../../../components/ui/card.tsx'
import { Input } from '../../../components/ui/input.tsx'
import { NativeSelect } from '../../../components/ui/select.tsx'
import { centsToInput, formatBRL, formatNumericDay } from '@financas/app-data/lib/format.ts'
import { formValues, useSubmitForm } from '../../../lib/form.ts'
import { useLoad } from '@financas/app-data/lib/useLoad.ts'
import { useOnline } from '../../../lib/useOnline.ts'
import { PATHS } from '@financas/app-data/auth/domain/authStep.ts'
import type { LedgerErrorCode } from '@financas/app-data/ledger/domain/errors.ts'
import type { Wish } from '@financas/app-data/ledger/domain/types.ts'
import { useLedgerData, useLedgerGateway } from '@financas/app-data/ledger/session/useLedger.ts'
import { BackLink } from '../../ledger/ui/BackLink.tsx'
import { ConfirmAction } from '../../ledger/ui/ConfirmAction.tsx'
import { LedgerError } from '../../ledger/ui/LedgerError.tsx'
import { LedgerGate } from '../../ledger/ui/LedgerGate.tsx'
import { PageHeader } from '../../ledger/ui/PageHeader.tsx'
import {
  CASH,
  simulateFormSchema,
  wishFormSchema,
  type SimulateForm,
} from '@financas/app-data/beforeBuying/domain/schemas.ts'
import {
  loadSimulationBase,
  simulate,
  type SimulationBase,
} from '@financas/app-data/beforeBuying/session/simulationBase.ts'

/** Decididos que aparecem na lista (os mais novos). */
const DECIDED_LIMIT = 10

/** O que preenche o simulador: um desejo da geladeira ("Ver se cabe"). */
interface Prefill {
  key: string
  item: string
  totalCents: Cents
  installments: number | null
  accountId: string | null
}

/**
 * Antes de comprar (ADR 0026): "Cabe no bolso?" encaixa a compra nas próximas
 * faturas sem gravar nada, e a geladeira guarda a vontade para a Preguiça
 * perguntar de novo em 7 dias.
 */
export function BeforeBuyingPage() {
  return (
    <div className="flex flex-col gap-4">
      <BackLink to={PATHS.home} label="Início" />
      <PageHeader
        title="Antes de comprar"
        description="Veja se a compra cabe nas próximas faturas, ou guarde a vontade na geladeira por uns dias."
      />
      <LedgerGate>
        <BeforeBuying />
      </LedgerGate>
    </div>
  )
}

function BeforeBuying() {
  const [prefill, setPrefill] = useState<Prefill | null>(null)
  const simulatorRef = useRef<HTMLHeadingElement>(null)

  // "Ver se cabe": o formulário é refeito com o desejo, e o foco vai para o
  // título do simulador (que continua montado), para quem usa teclado seguir junto.
  useEffect(() => {
    if (prefill === null) return
    simulatorRef.current?.focus()
    simulatorRef.current?.scrollIntoView({ block: 'start' })
  }, [prefill])

  return (
    <>
      <Simulator prefill={prefill} titleRef={simulatorRef} />
      <Fridge
        onCheck={(wish) => {
          setPrefill({
            key: `${wish.id}:${String(Date.now())}`,
            item: wish.title,
            totalCents: wish.amountCents,
            installments: wish.installmentCount,
            accountId: wish.accountId,
          })
        }}
      />
    </>
  )
}

// -----------------------------------------------------------------------------
// Cabe no bolso?
// -----------------------------------------------------------------------------

interface Outcome {
  text: string
  simulation: Simulation
  cardName: string | null
}

function Simulator({
  prefill,
  titleRef,
}: {
  prefill: Prefill | null
  titleRef: RefObject<HTMLHeadingElement | null>
}) {
  const gateway = useLedgerGateway()
  const { accounts, categories } = useLedgerData()
  const titleId = useId()
  const today = toLocalDate(new Date())

  const load = useCallback(
    () => loadSimulationBase(gateway, { accounts, categories, today }),
    // `today` muda só na virada do dia: a tela recarrega ao abrir de novo.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [gateway, accounts, categories],
  )
  const { result } = useLoad('simulation-base', load)

  if (result === null) {
    return (
      <p role="status" className="text-sm text-muted-foreground">
        Carregando…
      </p>
    )
  }
  if (!result.ok) return <LedgerError code={result.error} />

  return (
    <Card aria-labelledby={titleId}>
      <CardHeader className="pb-2">
        <h2
          ref={titleRef}
          id={titleId}
          tabIndex={-1}
          className="text-lg font-semibold tracking-tight focus:outline-none"
        >
          Cabe no bolso?
        </h2>
        <p className="text-sm text-muted-foreground">
          Simula a compra nas faturas dos próximos meses, pela média do que entra e sai. Nada é
          gravado.
        </p>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <SimulatorForm
          key={prefill?.key ?? 'vazio'}
          base={result.value}
          prefill={prefill}
          today={today}
        />
      </CardContent>
    </Card>
  )
}

function SimulatorForm({
  base,
  prefill,
  today,
}: {
  base: SimulationBase
  prefill: Prefill | null
  today: LocalDate
}) {
  const formRef = useRef<HTMLFormElement>(null)
  const [outcome, setOutcome] = useState<Outcome | null>(null)
  const form = useSubmitForm<typeof simulateFormSchema, LedgerErrorCode>(
    simulateFormSchema,
    (v) => {
      setOutcome(outcomeOf(base, v, prefill?.item ?? '', today))
      return Promise.resolve({ ok: true })
    },
    formRef,
  )
  const { cards } = base
  const prefilledCard = cards.find((c) => c.id === prefill?.accountId)?.id
  const defaultSource = prefilledCard ?? (prefill?.installments === 1 ? CASH : cards[0]?.id) ?? CASH

  return (
    <>
      <form
        ref={formRef}
        noValidate
        className="grid gap-4 sm:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault()
          void form.submit(formValues(e.currentTarget))
        }}
      >
        {prefill !== null && (
          <p className="text-sm sm:col-span-2">
            Simulando: <span className="font-medium">{prefill.item}</span>
          </p>
        )}
        <FormField label="Valor total" error={form.errors.amount}>
          {(control) => (
            <MoneyInput
              {...control}
              name="amount"
              placeholder="0,00"
              defaultValue={prefill === null ? '' : centsToInput(prefill.totalCents)}
            />
          )}
        </FormField>
        <FormField label="Como paga" error={form.errors.source}>
          {(control) => (
            <NativeSelect {...control} name="source" defaultValue={defaultSource}>
              {cards.map((c) => (
                <option key={c.id} value={c.id}>
                  Cartão {c.name}
                </option>
              ))}
              <option value={CASH}>À vista, da conta</option>
            </NativeSelect>
          )}
        </FormField>
        <FormField
          label="Parcelas"
          hint="No cartão: 1 = à vista. Até 48x."
          error={form.errors.installments}
        >
          {(control) => (
            <Input
              {...control}
              name="installments"
              inputMode="numeric"
              autoComplete="off"
              defaultValue={String(prefill?.installments ?? 1)}
            />
          )}
        </FormField>
        <FormField
          label="À vista sai por (opcional)"
          hint="Com desconto à vista, eu comparo com o parcelado."
          error={form.errors.cash}
        >
          {(control) => <MoneyInput {...control} name="cash" placeholder="0,00" />}
        </FormField>
        <div className="sm:col-span-2">
          <LedgerError code={form.formError} />
        </div>
        <div className="sm:col-span-2">
          <Button type="submit">Simular</Button>
        </div>
      </form>
      {cards.length === 0 && (
        <p className="text-sm text-muted-foreground">
          Sem cartão cadastrado, a simulação olha só o mês.{' '}
          <Link to={PATHS.accounts} className="underline underline-offset-4">
            Cadastrar cartão
          </Link>
        </p>
      )}
      {/* Sempre montada: o leitor de tela anuncia o veredito quando ele chega. */}
      <div aria-live="polite">
        {outcome !== null && <SimulationResult outcome={outcome} today={today} />}
      </div>
    </>
  )
}

function outcomeOf(
  base: SimulationBase,
  form: SimulateForm,
  item: string,
  today: LocalDate,
): Outcome {
  const card = base.cards.find((c) => c.id === form.cardId) ?? null
  const plan = {
    totalCents: form.totalCents,
    installments: form.installments,
    cardId: card?.id ?? null,
  }
  const simulation = simulate(base, plan, today)
  const ctx = { today, money: formatBRL, emoji: false }
  const label = {
    item,
    totalCents: form.totalCents,
    installments: form.installments,
    cardName: card?.name ?? null,
    endingLabel: (groupId: string) => base.groupNames.get(groupId),
  }
  const text = renderSimulation(simulation, label, ctx)
  if (form.cashCents === null || form.installments < 2) {
    return { text, simulation, cardName: label.cardName }
  }
  const offer = compareCashOffer({
    installmentTotalCents: form.totalCents,
    installments: form.installments,
    cashCents: form.cashCents,
  })
  const cash = simulate(base, { totalCents: form.cashCents, installments: 1, cardId: null }, today)
  const input = {
    cashCents: form.cashCents,
    installmentTotalCents: form.totalCents,
    installments: form.installments,
  }
  return {
    text: `${text}\n${renderCashOffer(offer, input, cash, ctx)}`,
    simulation,
    cardName: label.cardName,
  }
}

/**
 * Verde e vermelho ficam para entrada e saída de dinheiro (design system): o
 * veredito vai no texto, e a faixa só destaca quando aperta ou não cabe.
 */
const VERDICT_TONE: Record<Simulation['verdict'], string> = {
  fits: 'border-l-border',
  tight: 'border-l-warning',
  no_fit: 'border-l-warning',
  limit_only: 'border-l-border',
  unknown: 'border-l-border',
}

function SimulationResult({ outcome, today }: { outcome: Outcome; today: LocalDate }) {
  const { simulation } = outcome
  const months = simulation.months
  const showTable =
    months.length > 0 && (outcome.cardName !== null || simulation.minSlackCents !== null)
  return (
    <section
      aria-label="Resultado da simulação"
      className={`flex flex-col gap-3 rounded-lg border-l-4 bg-muted p-4 ${VERDICT_TONE[simulation.verdict]}`}
    >
      <p className="text-sm font-medium">
        {PLANNER.name} {PLANNER.emoji}
      </p>
      {outcome.text.split('\n').map((line) => (
        <p key={line} className="text-sm">
          {line}
        </p>
      ))}
      {showTable && (
        <div className="overflow-x-auto" role="region" aria-label="Meses da compra" tabIndex={0}>
          <table className="w-full text-sm tabular-nums">
            <thead>
              <tr className="text-left text-muted-foreground">
                <th scope="col" className="py-1 pr-3 font-medium">
                  Mês
                </th>
                {outcome.cardName !== null && (
                  <th scope="col" className="py-1 pr-3 text-right font-medium">
                    Fatura com a compra
                  </th>
                )}
                <th scope="col" className="py-1 pr-3 text-right font-medium">
                  Da compra
                </th>
                {simulation.minSlackCents !== null && (
                  <th scope="col" className="py-1 text-right font-medium">
                    Folga
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              {months.map((m) => (
                <tr key={m.month} className="border-t border-border">
                  <th scope="row" className="py-1 pr-3 text-left font-normal">
                    {shortMonth(m.month, today)}
                  </th>
                  {outcome.cardName !== null && (
                    <td className="py-1 pr-3 text-right">
                      {formatBRL(sumCents([m.billCents, m.purchaseCents]))}
                    </td>
                  )}
                  <td className="py-1 pr-3 text-right">{formatBRL(m.purchaseCents)}</td>
                  {simulation.minSlackCents !== null && (
                    <td
                      className={`py-1 text-right ${m.slackCents !== null && m.slackCents < 0 ? 'text-expense' : ''}`}
                    >
                      {m.slackCents === null ? '—' : formatBRL(m.slackCents)}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}

// -----------------------------------------------------------------------------
// Geladeira de desejos
// -----------------------------------------------------------------------------

const STATUS_LABEL: Record<WishStatus, string> = {
  waiting: 'esperando',
  still_want: 'ainda quer',
  gave_up: 'desistiu',
  bought: 'comprou',
}

function Fridge({ onCheck }: { onCheck: (wish: Wish) => void }) {
  const gateway = useLedgerGateway()
  const online = useOnline()
  const formRef = useRef<HTMLFormElement>(null)
  const titleId = useId()
  const [notice, setNotice] = useState<string | null>(null)
  const load = useCallback(() => gateway.listWishes(), [gateway])
  const { result, reload } = useLoad('wishes', load)

  const form = useSubmitForm<typeof wishFormSchema, LedgerErrorCode>(
    wishFormSchema,
    async (v) => {
      const created = await gateway.createWish({
        title: v.title,
        amountCents: v.amountCents,
        installmentCount: null,
        accountId: null,
      })
      if (created.ok) {
        formRef.current?.reset()
        setNotice(
          `Guardei ${created.value.title} de ${formatBRL(created.value.amountCents)} na geladeira. A ${PLANNER.name} pergunta de novo no dia ${formatNumericDay(created.value.remindOn)}.`,
        )
        reload()
      }
      return created
    },
    formRef,
  )

  const noticeRef = useRef<HTMLDivElement>(null)
  const done = (text: string) => {
    setNotice(text)
    reload()
    // O botão tocado some com o desejo decidido: o foco vai para o aviso.
    noticeRef.current?.focus()
  }

  const year = toLocalDate(new Date()).slice(0, 4)
  const wishes = result?.ok === true ? result.value : []
  const open = wishes.filter((w) => isWishOpen(w.status))
  const decided = wishes.filter((w) => !isWishOpen(w.status)).slice(0, DECIDED_LIMIT)
  const score = wishScoreboard(wishes, year)

  return (
    <Card aria-labelledby={titleId}>
      <CardHeader className="pb-2">
        <h2 id={titleId} className="text-lg font-semibold tracking-tight">
          Geladeira de desejos
        </h2>
        <p className="text-sm text-muted-foreground">
          Bateu vontade? Guarde aqui. Em 7 dias a {PLANNER.name} {PLANNER.emoji} pergunta se você
          ainda quer.
        </p>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {/* Sempre montada, para o aviso ser anunciado; o foco vem para ela após cada ação. */}
        <div ref={noticeRef} tabIndex={-1} aria-live="polite" className="focus:outline-none">
          {notice !== null && <Alert>{notice}</Alert>}
        </div>
        <form
          ref={formRef}
          noValidate
          className="grid gap-4 sm:grid-cols-[1fr_12rem_auto] sm:items-start"
          onSubmit={(e) => {
            e.preventDefault()
            void form.submit(formValues(e.currentTarget))
          }}
        >
          <FormField label="O que é" error={form.errors.title}>
            {(control) => (
              <Input
                {...control}
                name="title"
                autoComplete="off"
                placeholder="fone, tênis, mochila"
              />
            )}
          </FormField>
          <FormField label="Quanto custa" error={form.errors.amount}>
            {(control) => <MoneyInput {...control} name="amount" placeholder="0,00" />}
          </FormField>
          <Button type="submit" className="sm:mt-6" disabled={form.pending || !online}>
            {form.pending ? 'Guardando…' : 'Guardar'}
          </Button>
          <div className="sm:col-span-3">
            <LedgerError code={form.formError} />
          </div>
        </form>

        {score.gaveUpCount > 0 && (
          <p className="text-sm">
            Placar de {year}: {score.gaveUpCount}{' '}
            {score.gaveUpCount === 1 ? 'desejo esfriou' : 'desejos esfriaram'}, e{' '}
            <span className="font-medium">{formatBRL(score.gaveUpCents)}</span> ficaram com você.
          </p>
        )}

        {result === null ? (
          <p role="status" className="text-sm text-muted-foreground">
            Carregando…
          </p>
        ) : !result.ok ? (
          <LedgerError code={result.error} />
        ) : open.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nada na geladeira agora.</p>
        ) : (
          <ul className="flex flex-col divide-y border-y">
            {open.map((wish) => (
              <li key={wish.id} className="py-3">
                <OpenWish wish={wish} onCheck={onCheck} onDone={done} />
              </li>
            ))}
          </ul>
        )}

        {decided.length > 0 && (
          <section aria-labelledby={`${titleId}-resolvidos`} className="flex flex-col gap-2">
            <h3 id={`${titleId}-resolvidos`} className="text-sm font-medium text-muted-foreground">
              Resolvidos
            </h3>
            <ul className="flex flex-col divide-y border-y">
              {decided.map((wish) => (
                <li key={wish.id} className="py-3">
                  <DecidedWish wish={wish} onDone={done} />
                </li>
              ))}
            </ul>
          </section>
        )}
      </CardContent>
    </Card>
  )
}

function useWishAction(onDone: (text: string) => void) {
  const gateway = useLedgerGateway()
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<LedgerErrorCode | null>(null)
  const run = (id: string, status: WishStatus, text: string) => {
    setPending(true)
    setError(null)
    void gateway.setWishStatus(id, status).then((result) => {
      setPending(false)
      if (!result.ok) {
        setError(result.error)
        return
      }
      onDone(text)
    })
  }
  return { pending, error, setError, run }
}

function OpenWish({
  wish,
  onCheck,
  onDone,
}: {
  wish: Wish
  onCheck: (wish: Wish) => void
  onDone: (text: string) => void
}) {
  const gateway = useLedgerGateway()
  const online = useOnline()
  const action = useWishAction(onDone)
  const amount = formatBRL(wish.amountCents)
  const name = `${wish.title} de ${amount}`
  const when =
    wish.status === 'waiting'
      ? `pergunto no dia ${formatNumericDay(wish.remindOn)}`
      : STATUS_LABEL[wish.status]

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-baseline justify-between gap-4">
        <span className="min-w-0 truncate font-medium">{wish.title}</span>
        <span className="shrink-0 font-medium tabular-nums">{amount}</span>
      </div>
      <span className="text-sm text-muted-foreground">{when}</span>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          size="sm"
          variant="outline"
          aria-label={`Ver se cabe: ${name}`}
          onClick={() => {
            onCheck(wish)
          }}
        >
          Ver se cabe
        </Button>
        {wish.status === 'waiting' && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={action.pending || !online}
            aria-label={`Ainda quero: ${name}`}
            onClick={() => {
              action.run(
                wish.id,
                'still_want',
                `${wish.title}: ainda quer. A ${PLANNER.name} não pergunta de novo; decida quando quiser.`,
              )
            }}
          >
            Ainda quero
          </Button>
        )}
        <Button
          type="button"
          size="sm"
          disabled={action.pending || !online}
          aria-label={`Desisti: ${name}`}
          onClick={() => {
            action.run(wish.id, 'gave_up', `Desejo esfriou: ${amount} ficam com você.`)
          }}
        >
          Desisti
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={action.pending || !online}
          aria-label={`Comprei: ${name}`}
          onClick={() => {
            action.run(
              wish.id,
              'bought',
              `${wish.title}: comprado. Se ainda não lançou o gasto, lance em Lançamentos.`,
            )
          }}
        >
          Comprei
        </Button>
        <ConfirmAction
          label="Tirar"
          accessibleLabel={`Tirar da geladeira: ${name}`}
          question="Tirar da geladeira? Ele some da lista e do placar."
          confirmLabel="Tirar"
          onConfirm={async () => {
            const result = await gateway.deleteWish(wish.id)
            if (!result.ok) {
              action.setError(result.error)
              return
            }
            onDone(`Tirei ${wish.title} da geladeira.`)
          }}
        />
      </div>
      <LedgerError code={action.error} />
    </div>
  )
}

function DecidedWish({ wish, onDone }: { wish: Wish; onDone: (text: string) => void }) {
  const online = useOnline()
  const action = useWishAction(onDone)
  const amount = formatBRL(wish.amountCents)
  return (
    <div className="flex items-center gap-3">
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="flex items-baseline justify-between gap-4">
          <span className="min-w-0 truncate font-medium">{wish.title}</span>
          <span className="shrink-0 font-medium tabular-nums">{amount}</span>
        </span>
        <span className="text-sm text-muted-foreground">
          {STATUS_LABEL[wish.status]}
          {wish.decidedOn === null ? '' : ` em ${formatNumericDay(wish.decidedOn)}`}
        </span>
        <LedgerError code={action.error} />
      </span>
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={action.pending || !online}
        aria-label={`Desfazer: ${wish.title} de ${amount}`}
        onClick={() => {
          action.run(wish.id, 'still_want', `${wish.title} voltou para a geladeira.`)
        }}
      >
        Desfazer
      </Button>
    </div>
  )
}
