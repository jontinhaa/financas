import { X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router'

import { Button } from '../../../components/ui/button.tsx'
import { Card, CardContent } from '../../../components/ui/card.tsx'
import { formatDateTime } from '../../../lib/format.ts'
import { useLoad } from '../../../lib/useLoad.ts'
import { PATHS } from '../../auth/domain/authStep.ts'
import { LEDGER_ERROR_MESSAGES, ok, type LedgerErrorCode } from '../../ledger/domain/errors.ts'
import { useLedgerData, useLedgerGateway } from '../../ledger/session/useLedger.ts'
import { LedgerError } from '../../ledger/ui/LedgerError.tsx'
import { LedgerGate } from '../../ledger/ui/LedgerGate.tsx'
import { ALERTS_LIMIT, buildAlertViews, referencedTransactionIds } from '../domain/alertViews.ts'
import { useUnreadAlerts } from '../session/unreadAlerts.ts'

/**
 * Caixa de avisos dos vigias (ADR 0009): o que a Coruja, a Onça, o Jabuti, a
 * Arara e o Pirarucu viram. Abrir a tela marca os avisos como lidos; o "Novo"
 * fica até a próxima visita, para a pessoa saber o que chegou.
 */
export function AlertsPage() {
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">Avisos</h1>
        <p className="text-sm text-muted-foreground">
          Os vigias olham seus lançamentos a cada 15 minutos e avisam aqui.{' '}
          <Link to={PATHS.settings} className="font-medium underline underline-offset-4">
            Escolher vigias
          </Link>
        </p>
      </div>
      <LedgerGate>
        <Alerts />
      </LedgerGate>
    </div>
  )
}

function Alerts() {
  const gateway = useLedgerGateway()
  const { categories, accounts } = useLedgerData()
  const { refresh } = useUnreadAlerts()
  const [error, setError] = useState<LedgerErrorCode | null>(null)
  const [dismissing, setDismissing] = useState<string | null>(null)

  const load = useCallback(async () => {
    const alerts = await gateway.listAlerts(ALERTS_LIMIT)
    if (!alerts.ok) return alerts
    const ids = referencedTransactionIds(alerts.value)
    const transactions = ids.length === 0 ? ok([]) : await gateway.listTransactionsByIds(ids)
    if (!transactions.ok) return transactions
    // O nome do desejo só existe no banco: lê a geladeira só se houver lembrete dela.
    const wishes = alerts.value.some((a) => a.monitorKey === 'wish_check')
      ? await gateway.listWishes()
      : ok([])
    if (!wishes.ok) return wishes
    return ok({
      alerts: alerts.value,
      transactions: transactions.value,
      wishes: wishes.value,
    })
  }, [gateway])
  const { result, reload } = useLoad('alerts', load)

  // Quem abriu a tela leu: marca e atualiza o sino.
  useEffect(() => {
    if (!result?.ok) return
    const unread = result.value.alerts.filter((a) => a.readAt === null).map((a) => a.id)
    if (unread.length === 0) return
    void gateway.markAlertsRead(unread).then(() => {
      refresh()
    })
  }, [result, gateway, refresh])

  const views = useMemo(
    () =>
      !result?.ok
        ? []
        : buildAlertViews(result.value.alerts, {
            categories,
            accounts,
            transactions: result.value.transactions,
            wishes: result.value.wishes,
          }),
    [result, categories, accounts],
  )

  if (result === null) {
    return (
      <p role="status" className="text-sm text-muted-foreground">
        Carregando…
      </p>
    )
  }
  if (!result.ok) {
    return (
      <div className="flex flex-col items-start gap-3">
        <LedgerError code={result.error} />
        <Button variant="outline" onClick={reload}>
          Tentar de novo
        </Button>
      </div>
    )
  }
  if (views.length === 0) {
    return (
      <Card>
        <CardContent className="flex flex-col gap-2 pt-6">
          <p className="font-medium">Nenhum aviso por aqui.</p>
          <p className="text-sm text-muted-foreground">
            Quando aparecer cobrança repetida, gasto fora do normal, teto chegando perto, a quinzena
            acelerando ou o fechamento do mês, o aviso chega nesta tela.
          </p>
        </CardContent>
      </Card>
    )
  }

  return (
    <div className="flex flex-col gap-3">
      {error !== null && (
        <p role="alert" className="text-sm text-destructive">
          {LEDGER_ERROR_MESSAGES[error]}
        </p>
      )}
      <ul className="flex flex-col gap-3">
        {views.map((view) => (
          <li key={view.id}>
            <Card>
              <CardContent className="flex flex-col gap-2 pt-6">
                <p className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
                  <span className="font-medium text-foreground">{view.personaName}</span>
                  <span aria-hidden>·</span>
                  <time dateTime={view.createdAt}>{formatDateTime(view.createdAt)}</time>
                  {view.unread && (
                    <span className="rounded-full bg-secondary px-2 py-0.5 text-xs font-medium text-secondary-foreground">
                      Novo
                    </span>
                  )}
                </p>
                <h2 className="font-semibold">{view.title}</h2>
                <p className="text-sm">{view.body}</p>
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  {view.link !== null && (
                    <Button asChild variant="outline" size="sm">
                      <Link to={view.link.to}>{view.link.label}</Link>
                    </Button>
                  )}
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={dismissing === view.id}
                    aria-label={`Dispensar aviso: ${view.title}`}
                    onClick={() => {
                      setDismissing(view.id)
                      setError(null)
                      void gateway.dismissAlert(view.id).then((outcome) => {
                        setDismissing(null)
                        if (!outcome.ok) {
                          setError(outcome.error)
                          return
                        }
                        reload()
                        refresh()
                      })
                    }}
                  >
                    <X aria-hidden />
                    Dispensar
                  </Button>
                </div>
              </CardContent>
            </Card>
          </li>
        ))}
      </ul>
    </div>
  )
}
