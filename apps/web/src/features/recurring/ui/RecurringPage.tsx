import { monthName, PERSONAS, toLocalDate, type Cadence, type LocalDate } from '@financas/core'
import { useCallback, useId, useRef, useState } from 'react'
import { Link } from 'react-router'

import { Alert } from '../../../components/ui/alert.tsx'
import { Button } from '../../../components/ui/button.tsx'
import { Card, CardContent, CardHeader } from '../../../components/ui/card.tsx'
import { formatBRL, formatShortDay } from '@financas/app-data/lib/format.ts'
import { useLoad } from '@financas/app-data/lib/useLoad.ts'
import { useOnline } from '../../../lib/useOnline.ts'
import { PATHS } from '@financas/app-data/auth/domain/authStep.ts'
import type { LedgerErrorCode, LedgerResult } from '@financas/app-data/ledger/domain/errors.ts'
import { useLedgerData, useLedgerGateway } from '@financas/app-data/ledger/session/useLedger.ts'
import { BackLink } from '../../ledger/ui/BackLink.tsx'
import { LedgerError } from '../../ledger/ui/LedgerError.tsx'
import { LedgerGate } from '../../ledger/ui/LedgerGate.tsx'
import { PageHeader } from '../../ledger/ui/PageHeader.tsx'
import {
  confirmSeries,
  ignoreSeries,
  loadRecurring,
  MIN_MONTHS_FOR_MONTHLY,
  MIN_MONTHS_FOR_YEARLY,
  undoSeriesDecision,
  type RecurringView,
  type SeriesItem,
  type YearlyItem,
} from '@financas/app-data/recurring/session/recurringData.ts'

/** O aviso depois de uma ação, com o "Desfazer" quando dá. */
interface Notice {
  text: string
  undo: { seriesKey: string; cadence: Cadence } | null
}

/**
 * Contas que voltam (ADR 0027): o app acha no histórico o que se repete todo
 * mês e todo ano, e a pessoa decide: é conta fixa ou ignorar.
 */
export function RecurringPage() {
  return (
    <div className="flex flex-col gap-4">
      <BackLink to={PATHS.home} label="Início" />
      <PageHeader
        title="Contas que voltam"
        description="O que se repete todo mês e todo ano, achado nos seus lançamentos. Você confere e decide."
      />
      <LedgerGate>
        <Recurring />
      </LedgerGate>
    </div>
  )
}

function Recurring() {
  const gateway = useLedgerGateway()
  const { accounts } = useLedgerData()
  const online = useOnline()
  const today = toLocalDate(new Date())
  const [notice, setNotice] = useState<Notice | null>(null)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<LedgerErrorCode | null>(null)
  const noticeRef = useRef<HTMLDivElement>(null)

  const load = useCallback(
    () => loadRecurring(gateway, { accounts, today }),
    // `today` muda só na virada do dia: a tela recarrega ao abrir de novo.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [gateway, accounts],
  )
  const { result, reload } = useLoad('recurring', load)

  const run = (action: () => Promise<LedgerResult<void>>, next: Notice | null) => {
    setPending(true)
    setError(null)
    void action().then((outcome) => {
      setPending(false)
      if (!outcome.ok) {
        setError(outcome.error)
        return
      }
      setNotice(next)
      reload()
      // O botão tocado some com a série decidida: o foco vai para o aviso.
      noticeRef.current?.focus()
    })
  }
  const busy = pending || !online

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
                    const { seriesKey, cadence } = notice.undo ?? {
                      seriesKey: '',
                      cadence: 'monthly',
                    }
                    run(() => undoSeriesDecision(gateway, seriesKey, cadence), {
                      text: 'Desfeito: a conta voltou para conferir.',
                      undo: null,
                    })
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
      ) : (
        <Sections
          view={result.value}
          today={today}
          busy={busy}
          onConfirm={(item) => {
            run(() => confirmSeries(gateway, item.series), {
              text:
                item.series.cadence === 'yearly'
                  ? `${item.label} entrou nas contas do ano. A ${PERSONAS.annual_bill.name} ${PERSONAS.annual_bill.emoji} avisa 30 dias antes.`
                  : `${item.label} entrou nas fixas do mês.`,
              undo: { seriesKey: item.series.seriesKey, cadence: item.series.cadence },
            })
          }}
          onIgnore={(item) => {
            run(() => ignoreSeries(gateway, item.series), {
              text: `${item.label} não aparece mais aqui, e o ${PERSONAS.recurring_change.name} não avisa dela.`,
              undo: { seriesKey: item.series.seriesKey, cadence: item.series.cadence },
            })
          }}
          onRemove={(id, label) => {
            run(() => gateway.deleteSeriesDecision(id), {
              text: `${label} saiu da lista.`,
              undo: null,
            })
          }}
        />
      )}
    </>
  )
}

function Sections({
  view,
  today,
  busy,
  onConfirm,
  onIgnore,
  onRemove,
}: {
  view: RecurringView
  today: LocalDate
  busy: boolean
  onConfirm: (item: SeriesItem) => void
  onIgnore: (item: SeriesItem) => void
  onRemove: (id: string, label: string) => void
}) {
  if (view.historyMonths < MIN_MONTHS_FOR_MONTHLY) {
    return (
      <Card>
        <CardContent className="flex flex-col items-start gap-4 pt-6">
          <p className="text-sm">
            Preciso de pelo menos {MIN_MONTHS_FOR_MONTHLY} meses de lançamentos para achar o que se
            repete. Hoje tenho {view.historyMonths}. Importe extratos mais antigos para eu olhar o
            histórico.
          </p>
          <Button asChild variant="outline">
            <Link to={PATHS.importStatement}>Importar extrato</Link>
          </Button>
        </CardContent>
      </Card>
    )
  }

  const empty = view.toReview.length === 0 && view.fixed.length === 0 && view.yearly.length === 0

  return (
    <>
      {empty ? (
        <p className="text-sm text-muted-foreground">
          Nada se repete por aqui ainda. Quando a mesma cobrança vier dois meses seguidos, ela
          aparece aqui.
        </p>
      ) : (
        view.toReview.length > 0 && (
          <ToReview items={view.toReview} busy={busy} onConfirm={onConfirm} onIgnore={onIgnore} />
        )
      )}
      <Yearly view={view} today={today} busy={busy} onRemove={onRemove} />
      {view.fixed.length > 0 && <Fixed view={view} busy={busy} onRemove={onRemove} />}
    </>
  )
}

function seriesLine(item: SeriesItem): string {
  const { series } = item
  const next = `próxima lá por ${formatShortDay(series.nextOn)}`
  if (series.cadence === 'yearly') {
    const reserve =
      item.reserve === null ? '' : ` · guarde ${formatBRL(item.reserve.monthlyCents)} por mês`
    return `${formatBRL(series.typicalCents)} por ano · ${next}${reserve}`
  }
  return `${formatBRL(series.typicalCents)} por mês · ${next}`
}

function ToReview({
  items,
  busy,
  onConfirm,
  onIgnore,
}: {
  items: readonly SeriesItem[]
  busy: boolean
  onConfirm: (item: SeriesItem) => void
  onIgnore: (item: SeriesItem) => void
}) {
  const titleId = useId()
  return (
    <Card aria-labelledby={titleId}>
      <CardHeader className="pb-2">
        <h2 id={titleId} className="text-lg font-semibold tracking-tight">
          Para conferir · {items.length}
        </h2>
      </CardHeader>
      <CardContent>
        <ul className="flex flex-col divide-y border-y">
          {items.map((item) => {
            const change = item.series.priceChange
            return (
              <li
                key={`${item.series.cadence}:${item.series.seriesKey}`}
                className="flex flex-col gap-2 py-3"
              >
                <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                  <span className="min-w-0 break-words font-medium">{item.label}</span>
                  {change !== null && (
                    <span className="shrink-0 rounded-md bg-warning-soft px-2 py-0.5 text-xs font-medium text-warning">
                      Subiu {formatBRL(change.to.amountCents - change.from.amountCents)}
                    </span>
                  )}
                  {change === null && item.series.isNew && (
                    <span className="shrink-0 rounded-md bg-muted px-2 py-0.5 text-xs font-medium">
                      Nova
                    </span>
                  )}
                </div>
                <span className="text-sm text-muted-foreground">{seriesLine(item)}</span>
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    size="sm"
                    disabled={busy}
                    aria-label={`É conta fixa: ${item.label}`}
                    onClick={() => {
                      onConfirm(item)
                    }}
                  >
                    É conta fixa
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={busy}
                    aria-label={`Ignorar: ${item.label}`}
                    onClick={() => {
                      onIgnore(item)
                    }}
                  >
                    Ignorar
                  </Button>
                </div>
              </li>
            )
          })}
        </ul>
      </CardContent>
    </Card>
  )
}

function Yearly({
  view,
  today,
  busy,
  onRemove,
}: {
  view: RecurringView
  today: LocalDate
  busy: boolean
  onRemove: (id: string, label: string) => void
}) {
  const titleId = useId()
  if (view.yearly.length === 0) {
    return view.historyMonths < MIN_MONTHS_FOR_YEARLY ? (
      <p className="text-sm text-muted-foreground">
        As contas do ano aparecem com {MIN_MONTHS_FOR_YEARLY} meses de histórico (ou quando o IPVA,
        o IPTU ou o seguro aparecem). Hoje são {view.historyMonths}.
      </p>
    ) : null
  }
  return (
    <Card aria-labelledby={titleId}>
      <CardHeader className="pb-2">
        <h2 id={titleId} className="text-lg font-semibold tracking-tight">
          Contas do ano · {formatBRL(view.yearlyReserveCents)} por mês
        </h2>
        <p className="text-sm text-muted-foreground">
          Quanto separar por mês para cada uma chegar coberta. Não entra na previsão do mês.
        </p>
      </CardHeader>
      <CardContent>
        <ul className="flex flex-col divide-y border-y">
          {view.yearly.map((item: YearlyItem) => (
            <li key={item.decision.id} className="flex flex-col gap-2 py-3">
              <span className="font-medium">{item.label}</span>
              <span className="text-sm text-muted-foreground">
                {formatBRL(item.amountCents)} em {monthName(item.dueOn.slice(0, 7))}
                {item.dueOn > today
                  ? ` · guarde ${formatBRL(item.reserve.monthlyCents)} por mês`
                  : ''}
              </span>
              <div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  aria-label={`Tirar da lista: ${item.label}`}
                  onClick={() => {
                    onRemove(item.decision.id, item.label)
                  }}
                >
                  Tirar da lista
                </Button>
              </div>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  )
}

function Fixed({
  view,
  busy,
  onRemove,
}: {
  view: RecurringView
  busy: boolean
  onRemove: (id: string, label: string) => void
}) {
  const titleId = useId()
  return (
    <Card aria-labelledby={titleId}>
      <CardHeader className="pb-2">
        <h2 id={titleId} className="text-lg font-semibold tracking-tight">
          Fixas do mês · {formatBRL(view.fixedMonthlyCents)} por mês
        </h2>
      </CardHeader>
      <CardContent>
        <ul className="flex flex-col divide-y border-y">
          {view.fixed.map((item) => (
            <li
              key={item.decision?.id ?? item.series.seriesKey}
              className="flex flex-wrap items-center justify-between gap-2 py-3"
            >
              <div className="flex min-w-0 flex-col">
                <span className="truncate font-medium">{item.label}</span>
                <span className="text-sm text-muted-foreground">{seriesLine(item)}</span>
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={busy}
                aria-label={`Tirar da lista: ${item.label}`}
                onClick={() => {
                  if (item.decision !== null) onRemove(item.decision.id, item.label)
                }}
              >
                Tirar da lista
              </Button>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  )
}
