import { toLocalDate, type ParsedEntry } from '@financas/core'
import { useId, useState } from 'react'
import { Link } from 'react-router'

import { Button } from '../../../components/ui/button.tsx'
import { Card, CardContent, CardHeader } from '../../../components/ui/card.tsx'
import { Input } from '../../../components/ui/input.tsx'
import { formatBRL, formatShortDay } from '../../../lib/format.ts'
import { transactionPath } from '../../auth/domain/authStep.ts'
import { LEDGER_ERROR_MESSAGES } from '../../ledger/domain/errors.ts'
import { useLedgerData, useLedgerGateway } from '../../ledger/session/useLedger.ts'
import { answerNote, ENTRY_EXAMPLE, QUESTION_EXAMPLE } from '../domain/texts.ts'
import { categoryLabel, useAssistant, type AskOutcome } from '../session/useAssistant.ts'

type View =
  | { kind: 'idle' }
  | { kind: 'thinking' }
  | AskOutcome
  | { kind: 'saved'; id: string; description: string }

/**
 * "Lance ou pergunte" (ADR 0019): uma frase vira lançamento ("almoço 32
 * inter") e uma pergunta vira resposta ("quanto gastei com mercado?"). O core
 * resolve no aparelho; a IA só entra no que ele não entende, se a pessoa ligou.
 * Nada é gravado sem o toque em Lançar.
 */
export function AskBox({ onSaved }: { onSaved: () => void }) {
  const ask = useAssistant()
  const gateway = useLedgerGateway()
  const [view, setView] = useState<View>({ kind: 'idle' })
  const [text, setText] = useState('')
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  const inputId = useId()
  const hintId = useId()

  function submit() {
    const phrase = text.trim()
    if (phrase === '' || view.kind === 'thinking') return
    setView({ kind: 'thinking' })
    setSaveError(null)
    void ask(phrase).then(setView, () => {
      setView({ kind: 'failure', message: LEDGER_ERROR_MESSAGES.unknown })
    })
  }

  function save(entry: ParsedEntry) {
    setSaving(true)
    setSaveError(null)
    void gateway
      .createTransaction({
        accountId: entry.accountId,
        categoryId: entry.categoryId,
        amountCents: entry.amountCents,
        occurredOn: entry.occurredOn,
        description: entry.description,
      })
      .then((outcome) => {
        setSaving(false)
        if (!outcome.ok) {
          setSaveError(LEDGER_ERROR_MESSAGES[outcome.error])
          return
        }
        setView({ kind: 'saved', id: outcome.value.id, description: entry.description })
        setText('')
        onSaved()
      })
  }

  return (
    <Card aria-labelledby="lance-ou-pergunte">
      <CardHeader>
        <h2 id="lance-ou-pergunte" className="text-lg font-semibold tracking-tight">
          Lance ou pergunte
        </h2>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <form
          onSubmit={(event) => {
            event.preventDefault()
            submit()
          }}
          className="flex flex-col gap-2 sm:flex-row"
        >
          <label htmlFor={inputId} className="sr-only">
            Frase de lançamento ou pergunta
          </label>
          <Input
            id={inputId}
            value={text}
            maxLength={300}
            autoComplete="off"
            enterKeyHint="send"
            placeholder={ENTRY_EXAMPLE}
            aria-describedby={hintId}
            onChange={(e) => {
              setText(e.target.value)
            }}
          />
          <Button type="submit" disabled={view.kind === 'thinking' || text.trim() === ''}>
            {view.kind === 'thinking' ? 'Pensando…' : 'Enviar'}
          </Button>
        </form>
        <p id={hintId} className="text-sm text-muted-foreground">
          Ex.: {ENTRY_EXAMPLE} · {QUESTION_EXAMPLE}
        </p>
        {/* Sempre na página (vazia, só para leitores de tela): região que surge
            junto com o conteúdo costuma não ser anunciada. */}
        <div
          aria-live="polite"
          className={view.kind === 'idle' ? 'sr-only' : 'flex flex-col gap-3'}
        >
          <Result
            view={view}
            saving={saving}
            saveError={saveError}
            onSave={save}
            onDiscard={() => {
              setView({ kind: 'idle' })
            }}
          />
        </div>
      </CardContent>
    </Card>
  )
}

function Result({
  view,
  saving,
  saveError,
  onSave,
  onDiscard,
}: {
  view: View
  saving: boolean
  saveError: string | null
  onSave: (entry: ParsedEntry) => void
  onDiscard: () => void
}) {
  switch (view.kind) {
    case 'idle':
      return null
    case 'thinking':
      return <p className="text-sm text-muted-foreground">Lendo…</p>
    case 'failure':
      return <p className="text-sm">{view.message}</p>
    case 'answer': {
      const note = answerNote(view)
      return (
        <div className="flex flex-col gap-1">
          <p className="whitespace-pre-line text-sm">{view.text}</p>
          {note !== null && <p className="text-xs text-muted-foreground">{note}</p>}
        </div>
      )
    }
    case 'saved':
      return (
        <p className="text-sm">
          Lançado: {view.description}.{' '}
          <Link
            to={transactionPath(view.id)}
            className="inline-flex min-h-11 items-center font-medium text-primary underline-offset-4 hover:underline"
          >
            Editar
          </Link>
        </p>
      )
    case 'entry':
      return (
        <EntryPreview
          entry={view.entry}
          byAi={view.byAi}
          saving={saving}
          saveError={saveError}
          onSave={onSave}
          onDiscard={onDiscard}
        />
      )
  }
}

export function EntryPreview({
  entry,
  byAi,
  saving,
  saveError,
  onSave,
  onDiscard,
}: {
  entry: ParsedEntry
  byAi: boolean
  saving: boolean
  saveError: string | null
  onSave: (entry: ParsedEntry) => void
  onDiscard: () => void
}) {
  const { accounts, categories } = useLedgerData()
  const account = accounts.find((a) => a.id === entry.accountId)?.name ?? ''
  const category =
    entry.categoryId === null ? 'sem categoria' : categoryLabel(categories)(entry.categoryId)
  const today = toLocalDate(new Date())
  const day = entry.occurredOn === today ? 'hoje' : formatShortDay(entry.occurredOn)

  return (
    <div className="flex flex-col gap-3 rounded-lg border p-4">
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
        <dt className="text-muted-foreground">{entry.kind === 'expense' ? 'Gasto' : 'Receita'}</dt>
        <dd className="font-medium tabular-nums">
          {formatBRL(Math.abs(entry.amountCents))} · {entry.description}
        </dd>
        <dt className="text-muted-foreground">Conta</dt>
        <dd>
          {account} · {day}
        </dd>
        <dt className="text-muted-foreground">Categoria</dt>
        <dd>{category}</dd>
      </dl>
      {byAi && (
        <p className="text-xs text-muted-foreground">
          Li com a ajuda da IA. Confira antes de lançar.
        </p>
      )}
      {saveError !== null && (
        <p role="alert" className="text-sm text-destructive">
          {saveError}
        </p>
      )}
      <div className="flex flex-wrap gap-3">
        <Button
          disabled={saving}
          onClick={() => {
            onSave(entry)
          }}
        >
          {saving ? 'Lançando…' : 'Lançar'}
        </Button>
        <Button variant="outline" disabled={saving} onClick={onDiscard}>
          Descartar
        </Button>
      </div>
    </div>
  )
}
