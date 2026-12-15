import {
  MAX_AMOUNT_CENTS,
  monthName,
  parseBRL,
  PERSONAS,
  shiftMonth,
  sumCents,
  toLocalDate,
  type BudgetSuggestion,
  type Cents,
  type ClosingLine,
  type YearMonth,
} from '@financas/core'
import { Minus, Plus } from 'lucide-react'
import { useCallback, useId, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router'

import { MoneyInput } from '../../../components/money-input.tsx'
import { Alert } from '../../../components/ui/alert.tsx'
import { Button } from '../../../components/ui/button.tsx'
import { Card, CardContent, CardHeader } from '../../../components/ui/card.tsx'
import { Checkbox } from '../../../components/ui/checkbox.tsx'
import { Input } from '../../../components/ui/input.tsx'
import { NativeSelect } from '../../../components/ui/select.tsx'
import { centsToInput, formatBRL } from '../../../lib/format.ts'
import { useLoad } from '../../../lib/useLoad.ts'
import { useOnline } from '../../../lib/useOnline.ts'
import { budgetPath, PATHS } from '../../auth/domain/authStep.ts'
import type { LedgerGateway } from '../../ledger/data/ledgerGateway.ts'
import { ok, type LedgerErrorCode, type LedgerResult } from '../../ledger/domain/errors.ts'
import type { Category, Goal } from '../../ledger/domain/types.ts'
import { useLedgerData, useLedgerGateway } from '../../ledger/session/useLedger.ts'
import { BackLink } from '../../ledger/ui/BackLink.tsx'
import { LedgerError } from '../../ledger/ui/LedgerError.tsx'
import { LedgerGate } from '../../ledger/ui/LedgerGate.tsx'
import { PageHeader } from '../../ledger/ui/PageHeader.tsx'
import { closedMonthOf, loadClosing, type ClosingView } from '../session/closingData.ts'

const PIRARUCU = PERSONAS.monthly_close
const MAX_FOCUS = 31

/** O aviso depois de uma decisão, com o "Desfazer". */
interface Notice {
  text: string
  undo: (() => Promise<LedgerResult<void>>) | null
}

type Decision = 'budgets' | 'goal' | 'focus'

/**
 * Fechamento do mês em 5 minutos (ADR 0028): a leitura do mês que fechou e
 * três decisões de um toque para o mês novo. Cada uma tem "Pular" e
 * "Desfazer"; não há "Salvar tudo".
 */
export function ClosingPage() {
  const [params] = useSearchParams()
  const closed = closedMonthOf(params.get('mes'), toLocalDate(new Date()))
  const target = shiftMonth(closed, 1)
  return (
    <div className="flex flex-col gap-4">
      <BackLink to={PATHS.home} label="Início" />
      <PageHeader
        title={`Fechamento de ${monthName(closed)} ${PIRARUCU.emoji}`}
        description={`Olha como foi e decide três coisas para ${monthName(target)}. Dá para desfazer cada uma.`}
      />
      <LedgerGate>
        <Closing closed={closed} />
      </LedgerGate>
    </div>
  )
}

function Closing({ closed }: { closed: YearMonth }) {
  const gateway = useLedgerGateway()
  const { categories } = useLedgerData()
  const online = useOnline()
  const [notice, setNotice] = useState<Notice | null>(null)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<LedgerErrorCode | null>(null)
  const [skipped, setSkipped] = useState<ReadonlySet<Decision>>(new Set())
  // Os tetos de antes, para o "Desfazer" ficar no cartão mesmo depois de outra decisão.
  const [budgetUndo, setBudgetUndo] = useState<
    readonly { categoryId: string; plannedCents: Cents }[] | null
  >(null)
  const noticeRef = useRef<HTMLDivElement>(null)

  const load = useCallback(
    () => loadClosing(gateway, { closed, categories }),
    [gateway, closed, categories],
  )
  const { result, reload } = useLoad(`closing:${closed}`, load)

  const run = (action: () => Promise<LedgerResult<unknown>>, next: Notice, onDone?: () => void) => {
    setPending(true)
    setError(null)
    void action().then((outcome) => {
      setPending(false)
      if (!outcome.ok) {
        setError(outcome.error)
        return
      }
      setNotice(next)
      onDone?.()
      reload()
      // O formulário tocado vira texto: o foco vai para o aviso.
      noticeRef.current?.focus()
    })
  }
  const skip = (decision: Decision) => {
    setSkipped((s) => new Set([...s, decision]))
  }
  const busy = pending || !online
  const names = new Map(categories.map((c) => [c.id, c.name]))
  const nameOf = (id: string) => names.get(id) ?? 'Uma categoria'

  return (
    <>
      {/* Sempre montada, para o aviso ser anunciado; o foco vem para ela após cada ação. */}
      <div ref={noticeRef} tabIndex={-1} aria-live="polite" className="focus:outline-none">
        {notice !== null && (
          <Alert>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>{notice.text}</span>
              {notice.undo !== null && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() => {
                    const undo = notice.undo
                    if (undo !== null) run(undo, { text: 'Desfeito.', undo: null })
                  }}
                >
                  Desfazer
                </Button>
              )}
            </div>
          </Alert>
        )}
        <LedgerError code={error} />
      </div>

      {result === null ? (
        <p role="status" className="text-sm text-muted-foreground">
          Carregando…
        </p>
      ) : !result.ok ? (
        <LedgerError code={result.error} />
      ) : !result.value.hasActivity ? (
        <Card>
          <CardContent className="pt-6">
            <p className="text-sm">
              {`${capitalize(monthName(closed))} não tem lançamentos, então não tem o que fechar. ${capitalize(monthName(result.value.target))} já está correndo: lance pelo app ou pelo Telegram.`}
            </p>
          </CardContent>
        </Card>
      ) : (
        <>
          <Reading view={result.value} nameOf={nameOf} />
          <section aria-labelledby="decisoes" className="flex flex-col gap-4">
            <h2 id="decisoes" className="text-lg font-semibold tracking-tight">
              Três decisões para {monthName(result.value.target)}
            </h2>
            <BudgetDecision
              view={result.value}
              nameOf={nameOf}
              busy={busy}
              skipped={skipped.has('budgets')}
              onSkip={() => {
                skip('budgets')
              }}
              onUndo={
                budgetUndo === null
                  ? null
                  : () => {
                      const target = result.value.target
                      run(
                        () => gateway.setBudgets(target, budgetUndo),
                        { text: 'Desfeito: os tetos voltaram ao que eram.', undo: null },
                        () => {
                          setBudgetUndo(null)
                        },
                      )
                    }
              }
              onApply={(items) => {
                const target = result.value.target
                const previous = items.map((i) => ({
                  categoryId: i.categoryId,
                  plannedCents: i.currentCents,
                }))
                run(
                  () =>
                    gateway.setBudgets(
                      target,
                      items.map((i) => ({
                        categoryId: i.categoryId,
                        plannedCents: i.suggestedCents,
                      })),
                    ),
                  {
                    text: `Pronto: ${plural(items.length, 'teto ajustado', 'tetos ajustados')} para ${monthName(target)}.`,
                    // O Desfazer fica no próprio cartão dos tetos.
                    undo: null,
                  },
                  () => {
                    setBudgetUndo(previous)
                  },
                )
              }}
            />
            <GoalDecision
              view={result.value}
              busy={busy}
              skipped={skipped.has('goal')}
              onSkip={() => {
                skip('goal')
              }}
              onSave={(choice, amountCents, label) => {
                const target = result.value.target
                run(() => saveGoal(gateway, choice, target, amountCents), {
                  text: `${formatBRL(amountCents)} anotados na meta ${label}.`,
                  undo: () => undoGoal(gateway, target),
                })
              }}
              onUndo={() => {
                run(() => undoGoal(gateway, result.value.target), {
                  text: 'Desfeito: a sobra não está mais anotada.',
                  undo: null,
                })
              }}
            />
            <FocusDecision
              view={result.value}
              categories={categories}
              nameOf={nameOf}
              busy={busy}
              skipped={skipped.has('focus')}
              onSkip={() => {
                skip('focus')
              }}
              onSave={(categoryId, maxCount) => {
                const target = result.value.target
                run(() => gateway.setMonthFocus(target, categoryId, maxCount), {
                  text: `Foco valendo: ${nameOf(categoryId)} no máximo ${plural(maxCount, 'vez', 'vezes')} em ${monthName(target)}. O ${PIRARUCU.name} avisa quando chegar lá.`,
                  undo: () => undoFocus(gateway, target),
                })
              }}
              onUndo={() => {
                run(() => undoFocus(gateway, result.value.target), {
                  text: 'Desfeito: o mês ficou sem foco.',
                  undo: null,
                })
              }}
            />
            {isDone(result.value, skipped) && (
              <p className="text-sm font-medium">
                Fechamento feito. Bom {monthName(result.value.target)}!
              </p>
            )}
          </section>
        </>
      )}
    </>
  )
}

function isDone(view: ClosingView, skipped: ReadonlySet<Decision>): boolean {
  const budgets = skipped.has('budgets') || view.budgetSuggestions.length === 0
  const goal = skipped.has('goal') || view.allocation !== null || view.closing.leftoverCents <= 0
  const focus = skipped.has('focus') || view.focus !== null
  return budgets && goal && focus
}

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

function plural(count: number, one: string, many: string): string {
  return `${count.toLocaleString('pt-BR')} ${count === 1 ? one : many}`
}

type GoalChoice = { kind: 'existing'; goalId: string } | { kind: 'new'; name: string }

async function saveGoal(
  gateway: LedgerGateway,
  choice: GoalChoice,
  month: YearMonth,
  amountCents: Cents,
): Promise<LedgerResult<void>> {
  let goalId: string
  if (choice.kind === 'existing') {
    goalId = choice.goalId
  } else {
    // Tentar de novo depois de uma falha não cria a mesma meta duas vezes.
    const goals = await gateway.listGoals()
    if (!goals.ok) return goals
    const key = choice.name.trim().toLocaleLowerCase('pt-BR')
    const same = goals.value.find(
      (g) => !g.archived && g.name.trim().toLocaleLowerCase('pt-BR') === key,
    )
    if (same !== undefined) {
      goalId = same.id
    } else {
      const created = await gateway.createGoal(choice.name)
      if (!created.ok) return created
      goalId = created.value.id
    }
  }
  return gateway.setMonthGoal(goalId, month, amountCents)
}

async function undoGoal(gateway: LedgerGateway, month: YearMonth): Promise<LedgerResult<void>> {
  const found = await gateway.getGoalAllocation(month)
  if (!found.ok) return found
  return found.value === null ? ok(undefined) : gateway.deleteGoalAllocation(found.value.id)
}

async function undoFocus(gateway: LedgerGateway, month: YearMonth): Promise<LedgerResult<void>> {
  const found = await gateway.getMonthFocus(month)
  if (!found.ok) return found
  return found.value === null ? ok(undefined) : gateway.deleteMonthFocus(found.value.id)
}

// -----------------------------------------------------------------------------
// Leitura: deu certo, fugiu do plano, previsto × real
// -----------------------------------------------------------------------------

function lineText(line: ClosingLine, name: string): string {
  const diff = `${formatBRL(Math.abs(line.diffCents))} ${line.diffCents < 0 ? 'abaixo' : 'acima'}`
  return line.reference === 'budget'
    ? `${name}: ${formatBRL(line.spentCents)} de ${formatBRL(line.referenceCents)} (${diff})`
    : `${name}: ${formatBRL(line.spentCents)}, média de ${formatBRL(line.referenceCents)} (${diff})`
}

function Reading({ view, nameOf }: { view: ClosingView; nameOf: (id: string) => string }) {
  const { closing } = view
  const month = monthName(view.closed)
  return (
    <div className="grid gap-4 md:grid-cols-3">
      <ReadingCard
        id="deu-certo"
        title="Deu certo"
        lines={closing.wentWell.map((l) => lineText(l, nameOf(l.categoryId)))}
        empty={`Nenhuma categoria ficou abaixo do teto ou da média em ${month}.`}
      />
      <ReadingCard
        id="fugiu"
        title="Fugiu do plano"
        lines={closing.wentOff.map((l) => lineText(l, nameOf(l.categoryId)))}
        empty={`Nada passou do teto nem da média em ${month}.`}
      />
      <Card aria-labelledby="previsto-real">
        <CardHeader className="pb-2">
          <h2 id="previsto-real" className="text-base font-semibold tracking-tight">
            Previsto × real
          </h2>
        </CardHeader>
        <CardContent className="flex flex-col gap-1 text-sm">
          {closing.plannedCents === null ? (
            <p>Ainda não dá para comparar: falta teto ou um mês anterior com lançamentos.</p>
          ) : (
            <>
              <p>
                {closing.planned === 'budget' ? 'Previsto nos tetos' : 'Média dos meses anteriores'}
                : <span className="tabular-nums">{formatBRL(closing.plannedCents)}</span>
              </p>
              <p>
                Gasto de verdade:{' '}
                <span className="tabular-nums">{formatBRL(closing.comparedSpentCents)}</span>
              </p>
              <p className="text-muted-foreground">
                {plannedDiff(closing.comparedSpentCents, closing.plannedCents)}
              </p>
            </>
          )}
          <p className="pt-2">
            No mês: entraram <span className="tabular-nums">{formatBRL(closing.incomeCents)}</span>{' '}
            e saíram <span className="tabular-nums">{formatBRL(closing.spentCents)}</span>.
          </p>
        </CardContent>
      </Card>
    </div>
  )
}

function plannedDiff(spent: Cents, planned: Cents): string {
  const diff = sumCents([spent, -planned])
  if (diff === 0) return 'Bem no previsto.'
  return diff < 0
    ? `${formatBRL(-diff)} abaixo do previsto.`
    : `${formatBRL(diff)} acima do previsto.`
}

function ReadingCard({
  id,
  title,
  lines,
  empty,
}: {
  id: string
  title: string
  lines: string[]
  empty: string
}) {
  return (
    <Card aria-labelledby={id}>
      <CardHeader className="pb-2">
        <h2 id={id} className="text-base font-semibold tracking-tight">
          {title}
        </h2>
      </CardHeader>
      <CardContent className="text-sm">
        {lines.length === 0 ? (
          <p className="text-muted-foreground">{empty}</p>
        ) : (
          <ul className="flex flex-col gap-1">
            {lines.map((line) => (
              <li key={line} className="break-words">
                {line}
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  )
}

// -----------------------------------------------------------------------------
// As três decisões
// -----------------------------------------------------------------------------

function DecisionCard({
  id,
  step,
  title,
  children,
}: {
  id: string
  step: number
  title: string
  children: React.ReactNode
}) {
  return (
    <Card aria-labelledby={id}>
      <CardHeader className="pb-2">
        <h3 id={id} className="text-base font-semibold tracking-tight">
          {step} de 3 · {title}
        </h3>
      </CardHeader>
      <CardContent className="flex flex-col items-start gap-3 text-sm">{children}</CardContent>
    </Card>
  )
}

function SkipButton({
  onSkip,
  disabled,
  label,
}: {
  onSkip: () => void
  disabled: boolean
  /** Nome para leitor de tela: há um "Pular" em cada decisão. */
  label: string
}) {
  return (
    <Button type="button" variant="ghost" disabled={disabled} aria-label={label} onClick={onSkip}>
      Pular
    </Button>
  )
}

function BudgetDecision({
  view,
  nameOf,
  busy,
  skipped,
  onSkip,
  onUndo,
  onApply,
}: {
  view: ClosingView
  nameOf: (id: string) => string
  busy: boolean
  skipped: boolean
  onSkip: () => void
  /** Presente depois de ajustar: volta os tetos de antes. */
  onUndo: (() => void) | null
  onApply: (items: BudgetSuggestion[]) => void
}) {
  const [unchecked, setUnchecked] = useState<ReadonlySet<string>>(new Set())
  const title = 'Ajustar os tetos ao que você gasta de verdade'
  const suggestions = view.budgetSuggestions
  const chosen = suggestions.filter((s) => !unchecked.has(s.categoryId))

  if (onUndo !== null) {
    return (
      <DecisionCard id="decisao-tetos" step={1} title={title}>
        <p>Tetos ajustados para {monthName(view.target)}.</p>
        <Button type="button" variant="outline" disabled={busy} onClick={onUndo}>
          Desfazer os tetos
        </Button>
      </DecisionCard>
    )
  }
  if (suggestions.length === 0) {
    return (
      <DecisionCard id="decisao-tetos" step={1} title={title}>
        {view.closing.planned === 'budget' ? (
          <p>Os tetos já batem com a média do que você gasta. Nada para ajustar.</p>
        ) : (
          <>
            <p>Sem tetos ainda. Dá para criar no Orçamento, com o gasto do mês como base.</p>
            <Button asChild variant="outline">
              <Link to={budgetPath(view.target)}>Abrir o Orçamento</Link>
            </Button>
          </>
        )}
      </DecisionCard>
    )
  }
  if (skipped) {
    return (
      <DecisionCard id="decisao-tetos" step={1} title={title}>
        <p className="text-muted-foreground">Pulado: os tetos ficam como estão.</p>
      </DecisionCard>
    )
  }
  return (
    <DecisionCard id="decisao-tetos" step={1} title={title}>
      <p>A média dos últimos meses, arredondada para cima em R$ 10:</p>
      <ul className="flex w-full flex-col gap-2">
        {suggestions.map((s) => {
          const inputId = `teto-${s.categoryId}`
          return (
            <li key={s.categoryId} className="flex min-h-11 items-start gap-3">
              <Checkbox
                id={inputId}
                checked={!unchecked.has(s.categoryId)}
                onCheckedChange={(checked) => {
                  setUnchecked((set) => {
                    const next = new Set(set)
                    if (checked === true) next.delete(s.categoryId)
                    else next.add(s.categoryId)
                    return next
                  })
                }}
              />
              <label htmlFor={inputId} className="break-words">
                {nameOf(s.categoryId)}: {formatBRL(s.currentCents)} →{' '}
                <span className="font-medium">{formatBRL(s.suggestedCents)}</span>
              </label>
            </li>
          )
        })}
      </ul>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          disabled={busy || chosen.length === 0}
          onClick={() => {
            onApply(chosen)
          }}
        >
          Ajustar {plural(chosen.length, 'teto', 'tetos')}
        </Button>
        <SkipButton onSkip={onSkip} disabled={busy} label="Pular os tetos" />
      </div>
    </DecisionCard>
  )
}

function GoalDecision({
  view,
  busy,
  skipped,
  onSkip,
  onSave,
  onUndo,
}: {
  view: ClosingView
  busy: boolean
  skipped: boolean
  onSkip: () => void
  onSave: (choice: GoalChoice, amountCents: Cents, label: string) => void
  onUndo: () => void
}) {
  const formId = useId()
  const leftover = view.closing.leftoverCents
  const active = view.goals.filter((g) => !g.archived)
  const [editing, setEditing] = useState(false)
  const [choice, setChoice] = useState<string>(active[0]?.id ?? 'new')
  const [newName, setNewName] = useState('')
  const [changingValue, setChangingValue] = useState(false)
  const [value, setValue] = useState(leftover > 0 ? centsToInput(leftover) : '')
  const [invalid, setInvalid] = useState<'name' | 'value' | null>(null)
  const month = monthName(view.closed)

  if (leftover <= 0) {
    return (
      <DecisionCard id="decisao-sobra" step={2} title={`${capitalize(month)} fechou sem sobra`}>
        <p>
          Saíram {formatBRL(view.closing.spentCents)} e entraram{' '}
          {formatBRL(view.closing.incomeCents)}. Este mês a meta fica de fora. O foco abaixo ajuda{' '}
          {monthName(view.target)} a fechar no azul.
        </p>
      </DecisionCard>
    )
  }

  const title = `Sobraram ${formatBRL(leftover)}. Para onde vão?`
  const allocation = view.allocation
  if (allocation !== null && !editing) {
    const goal = view.goals.find((g) => g.id === allocation.goalId)
    return (
      <DecisionCard id="decisao-sobra" step={2} title={title}>
        <p>
          {formatBRL(allocation.amountCents)} anotados na meta {goal?.name ?? 'escolhida'}.
        </p>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={() => {
              setEditing(true)
            }}
          >
            Mudar
          </Button>
          <Button type="button" variant="ghost" disabled={busy} onClick={onUndo}>
            Desfazer
          </Button>
        </div>
      </DecisionCard>
    )
  }
  if (skipped) {
    return (
      <DecisionCard id="decisao-sobra" step={2} title={title}>
        <p className="text-muted-foreground">Pulado: a sobra fica na conta.</p>
      </DecisionCard>
    )
  }

  const submit = () => {
    const cents = changingValue ? parseBRL(value.trim()) : leftover
    if (cents === null || cents <= 0 || cents > MAX_AMOUNT_CENTS) {
      setInvalid('value')
      return
    }
    if (choice === 'new') {
      const name = newName.trim()
      if (name.length === 0 || name.length > 40) {
        setInvalid('name')
        return
      }
      setInvalid(null)
      setEditing(false)
      onSave({ kind: 'new', name }, cents, name)
      return
    }
    const goal: Goal | undefined = active.find((g) => g.id === choice)
    if (goal === undefined) return
    setInvalid(null)
    setEditing(false)
    onSave({ kind: 'existing', goalId: goal.id }, cents, goal.name)
  }

  return (
    <DecisionCard id="decisao-sobra" step={2} title={title}>
      <form
        className="flex w-full flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault()
          submit()
        }}
      >
        <fieldset className="flex flex-col gap-2">
          <legend className="pb-1 font-medium">Meta</legend>
          {active.map((g) => (
            <label key={g.id} className="flex min-h-11 items-center gap-2">
              <input
                type="radio"
                name={`${formId}-meta`}
                checked={choice === g.id}
                onChange={() => {
                  setChoice(g.id)
                }}
                className="size-4 accent-primary"
              />
              {g.name}
            </label>
          ))}
          <label className="flex min-h-11 items-center gap-2">
            <input
              type="radio"
              name={`${formId}-meta`}
              checked={choice === 'new'}
              onChange={() => {
                setChoice('new')
              }}
              className="size-4 accent-primary"
            />
            Nova meta
          </label>
        </fieldset>
        {choice === 'new' && (
          <div className="flex flex-col gap-1.5">
            <label htmlFor={`${formId}-nome`} className="font-medium">
              Nome da meta
            </label>
            <Input
              id={`${formId}-nome`}
              value={newName}
              maxLength={40}
              placeholder="Reserva, viagem, notebook…"
              aria-invalid={invalid === 'name'}
              aria-describedby={invalid === 'name' ? `${formId}-nome-erro` : undefined}
              onChange={(e) => {
                setNewName(e.target.value)
              }}
            />
            {invalid === 'name' && (
              <p id={`${formId}-nome-erro`} className="text-destructive">
                Dê um nome de até 40 letras para a meta.
              </p>
            )}
          </div>
        )}
        {changingValue ? (
          <div className="flex flex-col gap-1.5">
            <label htmlFor={`${formId}-valor`} className="font-medium">
              Valor
            </label>
            <MoneyInput
              id={`${formId}-valor`}
              value={value}
              aria-invalid={invalid === 'value'}
              aria-describedby={invalid === 'value' ? `${formId}-valor-erro` : undefined}
              onChange={(e) => {
                setValue(e.target.value)
              }}
            />
            {invalid === 'value' && (
              <p id={`${formId}-valor-erro`} className="text-destructive">
                Escreva um valor maior que zero, como 150 ou 150,50.
              </p>
            )}
          </div>
        ) : (
          <p className="flex flex-wrap items-center gap-x-3">
            Valor: {formatBRL(leftover)}
            <Button
              type="button"
              variant="link"
              className="min-h-11 px-0"
              onClick={() => {
                setChangingValue(true)
              }}
            >
              Mudar valor
            </Button>
          </p>
        )}
        <p className="text-muted-foreground">O app só anota. A transferência você faz no banco.</p>
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={busy}>
            Anotar na meta
          </Button>
          <Button type="button" variant="ghost" disabled={busy} onClick={onSkip}>
            Fica na conta
          </Button>
        </div>
      </form>
    </DecisionCard>
  )
}

function FocusDecision({
  view,
  categories,
  nameOf,
  busy,
  skipped,
  onSkip,
  onSave,
  onUndo,
}: {
  view: ClosingView
  categories: readonly Category[]
  nameOf: (id: string) => string
  busy: boolean
  skipped: boolean
  onSkip: () => void
  onSave: (categoryId: string, maxCount: number) => void
  onUndo: () => void
}) {
  const formId = useId()
  const options = categories.filter(
    (c) => c.kind === 'expense' && c.parentId === null && c.archivedAt === null,
  )
  const suggestion = view.focusSuggestion
  const [editing, setEditing] = useState(false)
  const [categoryId, setCategoryId] = useState(
    view.focus?.categoryId ?? suggestion?.categoryId ?? options[0]?.id ?? '',
  )
  const [count, setCount] = useState(view.focus?.maxCount ?? suggestion?.maxCount ?? 4)
  const target = monthName(view.target)
  const title = `Um foco para ${target}`
  const lastCount = view.lastCounts.get(categoryId) ?? 0

  if (view.focus !== null && !editing) {
    return (
      <DecisionCard id="decisao-foco" step={3} title={title}>
        <p>
          Foco valendo: {nameOf(view.focus.categoryId)} no máximo{' '}
          {plural(view.focus.maxCount, 'vez', 'vezes')} em {target}. O {PIRARUCU.name} avisa quando
          chegar lá.
        </p>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={() => {
              setEditing(true)
            }}
          >
            Mudar
          </Button>
          <Button type="button" variant="ghost" disabled={busy} onClick={onUndo}>
            Desfazer
          </Button>
        </div>
      </DecisionCard>
    )
  }
  if (skipped) {
    return (
      <DecisionCard id="decisao-foco" step={3} title={title}>
        <p className="text-muted-foreground">Pulado: {target} fica sem foco.</p>
      </DecisionCard>
    )
  }
  if (options.length === 0) {
    return (
      <DecisionCard id="decisao-foco" step={3} title={title}>
        <p>Crie uma categoria de gasto para escolher um foco.</p>
      </DecisionCard>
    )
  }

  return (
    <DecisionCard id="decisao-foco" step={3} title={title}>
      <form
        className="flex w-full flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault()
          if (categoryId === '') return
          setEditing(false)
          onSave(categoryId, count)
        }}
      >
        <div className="flex flex-col gap-1.5">
          <label htmlFor={`${formId}-categoria`} className="font-medium">
            Categoria
          </label>
          <NativeSelect
            id={`${formId}-categoria`}
            value={categoryId}
            onChange={(e) => {
              const next = e.target.value
              setCategoryId(next)
              const last = view.lastCounts.get(next) ?? 0
              if (last > 0) setCount(Math.max(1, last - 2))
            }}
          >
            {options.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </NativeSelect>
        </div>
        <div className="flex flex-col gap-1.5">
          <span id={`${formId}-vezes`} className="font-medium">
            No máximo quantas vezes?
          </span>
          <div role="group" aria-labelledby={`${formId}-vezes`} className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="icon"
              aria-label="Uma vez a menos"
              disabled={count <= 1}
              onClick={() => {
                setCount((c) => Math.max(1, c - 1))
              }}
            >
              <Minus aria-hidden className="size-4" />
            </Button>
            <output aria-live="polite" className="min-w-8 text-center text-base tabular-nums">
              {count}
            </output>
            <Button
              type="button"
              variant="outline"
              size="icon"
              aria-label="Uma vez a mais"
              disabled={count >= MAX_FOCUS}
              onClick={() => {
                setCount((c) => Math.min(MAX_FOCUS, c + 1))
              }}
            >
              <Plus aria-hidden className="size-4" />
            </Button>
          </div>
        </div>
        <p className="font-medium">
          {nameOf(categoryId)} no máximo {plural(count, 'vez', 'vezes')}
        </p>
        <p className="text-muted-foreground">
          Em {monthName(view.closed)} {lastCount === 1 ? 'foi' : 'foram'}{' '}
          {plural(lastCount, 'vez', 'vezes')}.
        </p>
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={busy}>
            Valer o foco
          </Button>
          <SkipButton onSkip={onSkip} disabled={busy} label="Pular o foco" />
        </div>
      </form>
    </DecisionCard>
  )
}
