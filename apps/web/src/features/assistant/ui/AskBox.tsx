import { phraseFromSharedText, toLocalDate, type ParsedEntry } from '@financas/core'
import { useEffect, useId, useRef, useState } from 'react'
import { Link } from 'react-router'

import { Button } from '../../../components/ui/button.tsx'
import { Card, CardContent, CardHeader } from '../../../components/ui/card.tsx'
import { Input } from '../../../components/ui/input.tsx'
import { formatBRL, formatShortDay } from '@financas/app-data/lib/format.ts'
import { transactionPath } from '@financas/app-data/auth/domain/authStep.ts'
import { LEDGER_ERROR_MESSAGES } from '@financas/app-data/ledger/domain/errors.ts'
import { useLedgerData, useLedgerGateway } from '@financas/app-data/ledger/session/useLedger.ts'
import type { PendingShare } from '../../share/shareInbox.ts'
import {
  answerNote,
  ENTRY_EXAMPLE,
  QUESTION_EXAMPLE,
  SHARE_TEXTS,
  sharedFailureMessage,
} from '@financas/app-data/assistant/domain/texts.ts'
import { categoryLabel } from '@financas/app-data/assistant/domain/categoryLabel.ts'
import { useAssistant, type AskOutcome } from '@financas/app-data/assistant/session/useAssistant.ts'

type View =
  | { kind: 'idle' }
  | { kind: 'thinking' }
  | AskOutcome
  | { kind: 'saved'; id: string; description: string }

/** Como a caixa começa quando chega um texto do compartilhar (fatia 13b). */
function startFromShare(shared: PendingShare | undefined): {
  view: View
  text: string
  received: string | null
  /** Frase a ler só com o parser local; null = nada a ler. */
  phrase: string | null
} {
  const idle = { view: { kind: 'idle' } as View, text: '', received: null, phrase: null }
  if (shared === undefined || shared.state === 'none') return idle
  if (shared.state === 'expired') {
    return { ...idle, view: { kind: 'failure', message: SHARE_TEXTS.expired } }
  }
  const found = phraseFromSharedText(shared.text)
  if (!found.ok) {
    return {
      ...idle,
      view: { kind: 'failure', message: sharedFailureMessage(found.reason) },
      received: shared.text,
    }
  }
  return {
    view: { kind: 'thinking' },
    text: found.phrase,
    received: shared.text,
    phrase: found.phrase,
  }
}

/**
 * "Lance ou pergunte" (ADR 0019): uma frase vira lançamento ("almoço 32
 * inter") e uma pergunta vira resposta ("quanto gastei com mercado?"). O core
 * resolve no aparelho; a IA só entra no que ele não entende, se a pessoa ligou.
 * Nada é gravado sem o toque em Lançar.
 *
 * `shared` é o texto do compartilhar do Android (fatia 13b). Dele sai só uma
 * frase candidata (o core tira nome, CPF e ID de comprovante), lida só pelo
 * parser local: a IA só entra se a pessoa editar e tocar em Enviar.
 */
export function AskBox({ onSaved, shared }: { onSaved: () => void; shared?: PendingShare }) {
  const ask = useAssistant()
  const gateway = useLedgerGateway()
  // O texto compartilhado decide o estado inicial; só a leitura (assíncrona) fica no efeito.
  const [start] = useState(() => startFromShare(shared))
  const [view, setView] = useState<View>(start.view)
  const [text, setText] = useState(start.text)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  /** O texto recebido pelo compartilhar, enquanto não for lançado nem descartado. */
  const [received, setReceived] = useState(start.received)
  const startedShare = useRef(false)
  const previewRef = useRef<HTMLDivElement>(null)
  const inputId = useId()
  const hintId = useId()

  useEffect(() => {
    if (startedShare.current) return
    startedShare.current = true
    // O foco vai para o resultado, não para o campo: o teclado cobriria a
    // prévia. Vale também para a falha, que assim é lida pelo leitor de tela
    // (a região viva não anuncia o que já estava lá ao abrir).
    const focusResult = () => previewRef.current?.focus()
    if (start.phrase === null) {
      if (start.view.kind === 'failure') focusResult()
      return
    }
    void ask(start.phrase, null, { allowAi: false }).then(
      (outcome) => {
        setView(
          outcome.kind === 'failure'
            ? { kind: 'failure', message: `${outcome.message} ${SHARE_TEXTS.adjust}` }
            : outcome,
        )
        focusResult()
      },
      () => {
        setView({ kind: 'failure', message: LEDGER_ERROR_MESSAGES.unknown })
        focusResult()
      },
    )
  }, [ask, start])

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
        setReceived(null)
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
        {received !== null && (
          <div className="flex flex-col gap-1">
            <p className="text-sm font-medium">{SHARE_TEXTS.badge}</p>
            <details className="text-sm">
              <summary className="min-h-11 cursor-pointer content-center text-muted-foreground">
                {SHARE_TEXTS.received}
              </summary>
              <p className="max-h-40 overflow-y-auto whitespace-pre-line break-words rounded-md border p-3">
                {received}
              </p>
            </details>
          </div>
        )}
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
          ref={previewRef}
          tabIndex={-1}
          aria-live="polite"
          className={view.kind === 'idle' ? 'sr-only' : 'flex flex-col gap-3 outline-none'}
        >
          <Result
            view={view}
            fromShare={received !== null}
            saving={saving}
            saveError={saveError}
            onSave={save}
            onDiscard={() => {
              setView({ kind: 'idle' })
              if (received !== null) {
                setReceived(null)
                setText('')
              }
            }}
          />
        </div>
      </CardContent>
    </Card>
  )
}

function Result({
  view,
  fromShare,
  saving,
  saveError,
  onSave,
  onDiscard,
}: {
  view: View
  fromShare: boolean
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
            className="inline-flex min-h-11 items-center font-medium text-link underline-offset-4 hover:underline"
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
          fromShare={fromShare}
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
  fromShare = false,
  saving,
  saveError,
  onSave,
  onDiscard,
}: {
  entry: ParsedEntry
  byAi: boolean
  fromShare?: boolean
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
      {fromShare && !byAi && (
        <p className="text-xs text-muted-foreground">{SHARE_TEXTS.previewNote}</p>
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
