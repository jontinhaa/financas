import { fitImport, prepareImport, type PreparedImport, type StatementRow } from '@financas/core'
import { useCallback, useId, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router'

import { FormField } from '../../../components/form-field.tsx'
import { Alert } from '../../../components/ui/alert.tsx'
import { Button } from '../../../components/ui/button.tsx'
import { Card, CardContent, CardHeader } from '../../../components/ui/card.tsx'
import { Input } from '../../../components/ui/input.tsx'
import { NativeSelect } from '../../../components/ui/select.tsx'
import { formatBRL, formatNumericDay } from '@financas/app-data/lib/format.ts'
import {
  browserImportPlatform,
  readFileBytes,
  sha256Hex,
} from '@financas/app-data/lib/importPlatform.ts'
import { useLoad } from '@financas/app-data/lib/useLoad.ts'
import { useOnline } from '../../../lib/useOnline.ts'
import { PATHS } from '@financas/app-data/auth/domain/authStep.ts'
import type { LedgerErrorCode, LedgerResult } from '@financas/app-data/ledger/domain/errors.ts'
import type { ImportOutcome, ImportRecord } from '@financas/app-data/ledger/domain/types.ts'
import { useLedgerData, useLedgerGateway } from '@financas/app-data/ledger/session/useLedger.ts'
import { ConfirmAction } from '../../ledger/ui/ConfirmAction.tsx'
import { LedgerError } from '../../ledger/ui/LedgerError.tsx'
import { LedgerGate } from '../../ledger/ui/LedgerGate.tsx'
import { PageHeader } from '../../ledger/ui/PageHeader.tsx'
import {
  buildImportRows,
  suggestionsFor,
} from '@financas/app-data/import/domain/buildImportRows.ts'
import {
  describeSkipped,
  FIT_TEXT,
  FORMAT_LABELS,
  IMPORT_ERROR_MESSAGES,
  askPurchaseText,
  ONLY_INCOME_TEXT,
  plural,
} from '@financas/app-data/import/domain/importText.ts'

export function ImportPage() {
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Importar extrato"
        description="O arquivo é lido aqui no aparelho. Só os lançamentos vão para o servidor."
      />
      <LedgerGate>
        <Import />
      </LedgerGate>
    </div>
  )
}

type Step =
  | { kind: 'pick' }
  | { kind: 'reading' }
  | { kind: 'file_error'; message: string }
  | { kind: 'preview'; prepared: PreparedImport }
  | { kind: 'saving'; prepared: PreparedImport }
  | { kind: 'done'; outcome: ImportOutcome }

function Import() {
  const gateway = useLedgerGateway()
  const { accounts, categories } = useLedgerData()
  const online = useOnline()
  const fileRef = useRef<HTMLInputElement>(null)
  const [step, setStep] = useState<Step>({ kind: 'pick' })
  const [saveError, setSaveError] = useState<LedgerErrorCode | null>(null)
  // A resposta sobre a linha que o arquivo não explica; vale para este arquivo e esta conta.
  const [isPurchase, setIsPurchase] = useState<boolean | null>(null)

  // Extrato entra em conta comum e fatura em cartão (ADRs 0015 e 0051). A conta
  // escolhida é conferida contra o arquivo na prévia.
  const eligible = accounts.filter((a) => a.archivedAt === null)
  const [accountId, setAccountId] = useState(
    (eligible.find((a) => a.kind !== 'credit_card') ?? eligible[0])?.id ?? '',
  )
  const chosen = eligible.find((a) => a.id === accountId)

  const loadRules = useCallback(() => gateway.listRules(), [gateway])
  const rules = useLoad('rules', loadRules)
  const loadHistory = useCallback(() => gateway.listImports(), [gateway])
  const history = useLoad('imports', loadHistory)

  const prepared = step.kind === 'preview' || step.kind === 'saving' ? step.prepared : null
  const ruleList = rules.result?.ok === true ? rules.result.value : null
  // O CSV que não diz o que é segue a conta: num cartão, compra é gasto (falha FF).
  const isCard = chosen?.kind === 'credit_card'
  const fit = useMemo(
    () => (prepared === null ? null : fitImport(prepared, isCard, isPurchase)),
    [prepared, isCard, isPurchase],
  )
  const ready = fit?.ok === true ? fit.prepared : prepared
  const suggestions = useMemo(
    () => (ready === null ? [] : suggestionsFor(ready.rows, ruleList ?? [], categories)),
    [ready, ruleList, categories],
  )

  if (eligible.length === 0) {
    return (
      <Card>
        <CardContent className="flex flex-col items-start gap-3 pt-6">
          <p className="text-sm">
            Para importar, cadastre a conta do extrato (conta corrente, poupança, carteira ou cartão
            de crédito).
          </p>
          <Button asChild>
            <Link to={PATHS.accounts}>Cadastrar conta</Link>
          </Button>
        </CardContent>
      </Card>
    )
  }

  async function readFile(file: File) {
    setSaveError(null)
    setIsPurchase(null)
    setStep({ kind: 'reading' })
    let bytes: Uint8Array
    try {
      bytes = await readFileBytes(file)
    } catch {
      setStep({ kind: 'file_error', message: 'Não consegui ler o arquivo. Escolha de novo.' })
      return
    }
    let result: ReturnType<typeof prepareImport>
    try {
      result = prepareImport(bytes, browserImportPlatform)
    } catch {
      // TextDecoder sem suporte ao charset do arquivo, por exemplo.
      setStep({ kind: 'file_error', message: 'Não consegui ler o arquivo. Escolha de novo.' })
      return
    }
    setStep(
      result.ok
        ? { kind: 'preview', prepared: result.value }
        : { kind: 'file_error', message: IMPORT_ERROR_MESSAGES[result.error] },
    )
  }

  async function save(current: PreparedImport) {
    if (ready === null) return
    setSaveError(null)
    setStep({ kind: 'saving', prepared: current })
    let result: Awaited<ReturnType<typeof gateway.importTransactions>>
    try {
      const rows = await buildImportRows(accountId, ready.rows, suggestions, sha256Hex)
      result = await gateway.importTransactions(accountId, current.format, rows)
    } catch {
      // crypto.subtle só existe em HTTPS (ou localhost): sem ele, o hash falha.
      setSaveError('unknown')
      setStep({ kind: 'preview', prepared: current })
      return
    }
    if (!result.ok) {
      setSaveError(result.error)
      setStep({ kind: 'preview', prepared: current })
      return
    }
    setStep({ kind: 'done', outcome: result.value })
    history.reload()
  }

  function reset() {
    setSaveError(null)
    setStep({ kind: 'pick' })
    if (fileRef.current !== null) fileRef.current.value = ''
  }

  const busy = step.kind === 'reading' || step.kind === 'saving'

  return (
    <>
      <Card>
        <CardContent className="flex flex-col gap-4 pt-6">
          <FormField
            label="Conta do extrato"
            hint={
              chosen?.kind === 'credit_card'
                ? 'Cartão: use o arquivo da fatura, em OFX ou CSV.'
                : undefined
            }
          >
            {(control) => (
              <NativeSelect
                {...control}
                value={accountId}
                disabled={busy}
                onChange={(e) => {
                  setAccountId(e.target.value)
                  setIsPurchase(null)
                }}
              >
                {eligible.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.kind === 'credit_card' ? `${a.name} (cartão)` : a.name}
                  </option>
                ))}
              </NativeSelect>
            )}
          </FormField>
          <FormField label="Arquivo (OFX ou CSV)" hint="No Itaú e no Inter: Extrato › Exportar.">
            {(control) => (
              <Input
                {...control}
                ref={fileRef}
                type="file"
                accept=".ofx,.csv,.txt,text/csv,application/x-ofx"
                disabled={busy}
                className="h-auto py-2"
                onChange={(e) => {
                  const file = e.target.files?.[0]
                  if (file !== undefined) void readFile(file)
                }}
              />
            )}
          </FormField>
          {step.kind === 'reading' && (
            <p role="status" className="text-sm text-muted-foreground">
              Lendo o arquivo…
            </p>
          )}
          {step.kind === 'file_error' && <Alert variant="destructive">{step.message}</Alert>}
        </CardContent>
      </Card>

      {prepared !== null && ready !== null && fit !== null && (
        <Preview
          prepared={ready}
          mismatch={fit.ok ? null : fit.needs}
          onlyIncome={fit.ok && fit.onlyIncome}
          ask={fit.ok ? fit.ask : null}
          isPurchase={isPurchase}
          onAnswer={setIsPurchase}
          suggested={suggestions.filter((s) => s !== null).length}
          saving={step.kind === 'saving'}
          online={online}
          error={saveError}
          onImport={() => void save(prepared)}
          onCancel={reset}
        />
      )}

      {step.kind === 'done' && <Done outcome={step.outcome} onAgain={reset} />}

      <History
        state={history.result}
        onUndo={async (record) => {
          const result = await gateway.deleteImport(record.id)
          history.reload()
          return result.ok ? null : result.error
        }}
      />
    </>
  )
}

function Preview({
  prepared,
  mismatch,
  onlyIncome,
  ask,
  isPurchase,
  onAnswer,
  suggested,
  saving,
  online,
  error,
  onImport,
  onCancel,
}: {
  prepared: PreparedImport
  mismatch: keyof typeof FIT_TEXT | null
  onlyIncome: boolean
  ask: StatementRow | null
  isPurchase: boolean | null
  onAnswer: (isPurchase: boolean) => void
  suggested: number
  saving: boolean
  online: boolean
  error: LedgerErrorCode | null
  onImport: () => void
  onCancel: () => void
}) {
  const titleId = useId()
  const { format, rows, skipped, period, totals } = prepared
  const skippedText = describeSkipped(skipped)
  return (
    <Card aria-labelledby={titleId}>
      <CardHeader>
        <h2 id={titleId} className="text-lg font-semibold tracking-tight">
          {prepared.statementKind === 'credit_card' ? 'Fatura ' : ''}
          {FORMAT_LABELS[format]} · {formatNumericDay(period.first)} a{' '}
          {formatNumericDay(period.last)}
        </h2>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <dl className="grid grid-cols-1 gap-2 text-sm sm:grid-cols-3">
          <div className="flex justify-between gap-4 sm:flex-col sm:justify-start">
            <dt className="text-muted-foreground">Lançamentos</dt>
            <dd className="font-semibold tabular-nums">{rows.length.toLocaleString('pt-BR')}</dd>
          </div>
          <div className="flex justify-between gap-4 sm:flex-col sm:justify-start">
            <dt className="text-muted-foreground">Entradas</dt>
            <dd className="font-semibold text-income tabular-nums">
              {formatBRL(totals.incomeCents)}
            </dd>
          </div>
          <div className="flex justify-between gap-4 sm:flex-col sm:justify-start">
            <dt className="text-muted-foreground">Saídas</dt>
            <dd className="font-semibold text-expense tabular-nums">
              {formatBRL(totals.expenseCents)}
            </dd>
          </div>
        </dl>
        {suggested > 0 && (
          <p className="text-sm">
            {plural(suggested, 'já vem', 'já vêm')} com categoria sugerida pelas suas regras.
          </p>
        )}
        {skippedText !== null && <p className="text-sm text-muted-foreground">{skippedText}</p>}
        <p className="text-sm text-muted-foreground">
          O que já estiver no app não entra de novo. Os novos vão para a fila de revisão.
        </p>
        {mismatch !== null && <Alert variant="warning">{FIT_TEXT[mismatch]}</Alert>}
        {onlyIncome && <Alert variant="warning">{ONLY_INCOME_TEXT}</Alert>}
        {ask !== null && (
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-2 text-sm">{askPurchaseText(ask)}</legend>
            <div className="flex flex-wrap gap-2">
              {(
                [
                  ['É uma compra', true],
                  ['É pagamento ou estorno', false],
                ] as const
              ).map(([title, value]) => (
                <Button
                  key={title}
                  type="button"
                  variant={isPurchase === value ? 'default' : 'outline'}
                  aria-pressed={isPurchase === value}
                  disabled={saving}
                  onClick={() => {
                    onAnswer(value)
                  }}
                >
                  {title}
                </Button>
              ))}
            </div>
          </fieldset>
        )}
        <LedgerError code={error} />
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            disabled={
              saving || !online || mismatch !== null || (ask !== null && isPurchase === null)
            }
            onClick={onImport}
          >
            {saving
              ? 'Importando…'
              : `Importar ${plural(rows.length, 'lançamento', 'lançamentos')}`}
          </Button>
          <Button type="button" variant="ghost" disabled={saving} onClick={onCancel}>
            Trocar arquivo
          </Button>
        </div>
      </CardContent>
    </Card>
  )
}

function Done({ outcome, onAgain }: { outcome: ImportOutcome; onAgain: () => void }) {
  const { inserted, existing } = outcome
  const text =
    inserted === 0
      ? `Nada novo: ${existing === 1 ? 'o lançamento desse arquivo já estava' : `os ${existing.toLocaleString('pt-BR')} lançamentos desse arquivo já estavam`} no app.`
      : `${plural(inserted, 'novo', 'novos')}${existing > 0 ? `, ${plural(existing, 'já estava', 'já estavam')} no app` : ''}.`
  return (
    <Card>
      <CardContent className="flex flex-col items-start gap-3 pt-6">
        <Alert className="w-full">{text}</Alert>
        <div className="flex flex-wrap gap-2">
          {inserted > 0 && (
            <Button asChild>
              <Link to={PATHS.review}>Revisar agora</Link>
            </Button>
          )}
          <Button type="button" variant="outline" onClick={onAgain}>
            Importar outro arquivo
          </Button>
        </div>
      </CardContent>
    </Card>
  )
}

function History({
  state,
  onUndo,
}: {
  state: LedgerResult<ImportRecord[]> | null
  onUndo: (record: ImportRecord) => Promise<LedgerErrorCode | null>
}) {
  const { accounts } = useLedgerData()
  const [error, setError] = useState<LedgerErrorCode | null>(null)
  if (state === null || (state.ok && state.value.length === 0)) return null

  return (
    <section aria-labelledby="importacoes" className="flex flex-col gap-2">
      <h2 id="importacoes" className="text-sm font-medium text-muted-foreground">
        Importações recentes
      </h2>
      {!state.ok ? (
        <LedgerError code={state.error} />
      ) : (
        <Card>
          <LedgerError code={error} />
          <ul className="flex flex-col divide-y">
            {state.value.map((record) => {
              const account = accounts.find((a) => a.id === record.accountId)
              const count = plural(record.rowsInserted, 'lançamento', 'lançamentos')
              return (
                <li key={record.id} className="flex flex-col gap-2 px-4 py-3">
                  <span className="text-sm">
                    <span className="font-medium">{account?.name ?? 'Conta'}</span> ·{' '}
                    {formatNumericDay(record.firstDate)} a {formatNumericDay(record.lastDate)} ·{' '}
                    {count}
                  </span>
                  <div>
                    <ConfirmAction
                      label="Desfazer"
                      question={`Desfazer essa importação? Até ${count} ${record.rowsInserted === 1 ? 'sai' : 'saem'} do app, inclusive os que você já revisou e os que juntou com um lançado à mão (“é o mesmo”).`}
                      confirmLabel="Desfazer importação"
                      onConfirm={async () => {
                        setError(await onUndo(record))
                      }}
                    />
                  </div>
                </li>
              )
            })}
          </ul>
        </Card>
      )}
    </section>
  )
}
