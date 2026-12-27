import { sumCents } from '@financas/core'
import { useCallback, useRef, useState } from 'react'
import { Link } from 'react-router'

import { FormField } from '../../../components/form-field.tsx'
import { Alert } from '../../../components/ui/alert.tsx'
import { Button } from '../../../components/ui/button.tsx'
import { Card, CardContent, CardHeader } from '../../../components/ui/card.tsx'
import { Input } from '../../../components/ui/input.tsx'
import { formatBRL, formatNumericDay } from '@financas/app-data/lib/format.ts'
import { formValues, useSubmitForm } from '../../../lib/form.ts'
import { useLoad } from '@financas/app-data/lib/useLoad.ts'
import { useOnline } from '../../../lib/useOnline.ts'
import { PATHS } from '@financas/app-data/auth/domain/authStep.ts'
import type { LedgerErrorCode } from '@financas/app-data/ledger/domain/errors.ts'
import type { Transaction } from '@financas/app-data/ledger/domain/types.ts'
import { useLedgerGateway } from '@financas/app-data/ledger/session/useLedger.ts'
import { ConfirmAction } from '../../ledger/ui/ConfirmAction.tsx'
import { LedgerError } from '../../ledger/ui/LedgerError.tsx'
import { reimbursementFormSchema } from '@financas/app-data/dashboard/domain/schemas.ts'

/**
 * "Alguém vai te devolver?" na edição de um gasto (ADR 0016). A parte que
 * alguém vai devolver sai do gasto do mês e aparece em "Te devem".
 */
export function ReimbursementSection({ expense }: { expense: Transaction }) {
  const gateway = useLedgerGateway()
  const online = useOnline()
  const formRef = useRef<HTMLFormElement>(null)
  const load = useCallback(() => gateway.listReimbursements(), [gateway])
  const { result, reload } = useLoad(`reimbursements:${expense.id}`, load)
  const [notice, setNotice] = useState<string | null>(null)
  const [deleteError, setDeleteError] = useState<LedgerErrorCode | null>(null)

  const mine =
    result?.ok === true ? result.value.filter((r) => r.expenseTransactionId === expense.id) : []
  const availableCents = sumCents([-expense.amountCents, ...mine.map((r) => -r.amountCents)])

  const { errors, formError, pending, submit } = useSubmitForm(
    reimbursementFormSchema(availableCents),
    async (values) => {
      setNotice(null)
      const created = await gateway.createReimbursement({
        expenseTransactionId: expense.id,
        ...values,
      })
      if (!created.ok) return created
      formRef.current?.reset()
      setNotice(
        `${values.debtorName} te deve ${formatBRL(values.amountCents)}. Está em “Te devem”.`,
      )
      reload()
      return { ok: true }
    },
    formRef,
  )

  return (
    <Card aria-labelledby="devolver">
      <CardHeader>
        <h2 id="devolver" className="text-lg font-semibold tracking-tight">
          Alguém vai te devolver?
        </h2>
        <p className="text-sm text-muted-foreground">
          Pagou por alguém? A parte da pessoa não conta como seu gasto até ela pagar.
        </p>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {notice !== null && (
          <Alert role="status" aria-live="polite">
            {notice}{' '}
            <Link to={PATHS.receivables} className="font-medium underline">
              Ver
            </Link>
          </Alert>
        )}
        {result?.ok === false && <LedgerError code={result.error} />}
        {mine.length > 0 && (
          <ul className="flex flex-col divide-y text-sm">
            {mine.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 py-2">
                <span className="min-w-0">
                  <span className="font-medium">{r.debtorName}</span> ·{' '}
                  <span className="tabular-nums">{formatBRL(r.amountCents)}</span>
                  <span className="text-muted-foreground">
                    {r.settledOn === null
                      ? ' · em aberto'
                      : ` · recebido ${formatNumericDay(r.settledOn)}`}
                  </span>
                </span>
                <ConfirmAction
                  label="Excluir"
                  accessibleLabel={`Excluir ${formatBRL(r.amountCents)} de ${r.debtorName}`}
                  question="Excluir? O valor volta a contar como seu gasto."
                  confirmLabel="Excluir"
                  onConfirm={async () => {
                    setDeleteError(null)
                    const deleted = await gateway.deleteReimbursement(r.id)
                    if (!deleted.ok) {
                      setDeleteError(deleted.error)
                      return
                    }
                    setNotice(`${r.debtorName}: ${formatBRL(r.amountCents)} excluído.`)
                    reload()
                  }}
                />
              </li>
            ))}
          </ul>
        )}
        <LedgerError code={deleteError} />
        {result?.ok === true && availableCents > 0 && (
          <form
            ref={formRef}
            noValidate
            className="flex flex-col gap-3 sm:flex-row sm:items-start"
            onSubmit={(e) => {
              e.preventDefault()
              void submit(formValues(e.currentTarget))
            }}
          >
            <FormField label="Quem" error={errors.debtorName} className="flex-1">
              {(control) => <Input {...control} name="debtorName" autoComplete="off" />}
            </FormField>
            <FormField
              label="Quanto"
              hint={`Até ${formatBRL(availableCents)}`}
              error={errors.amount}
              className="sm:w-40"
            >
              {(control) => (
                <Input {...control} name="amount" inputMode="decimal" autoComplete="off" />
              )}
            </FormField>
            <Button type="submit" className="sm:mt-6.5" disabled={pending || !online}>
              {pending ? 'Salvando…' : 'Adicionar'}
            </Button>
          </form>
        )}
        <LedgerError code={formError} />
      </CardContent>
    </Card>
  )
}
