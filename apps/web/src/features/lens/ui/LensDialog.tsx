import { CATALOG, type CatalogEntry, type LensAnswer } from '@financas/core'
import { Search, X } from 'lucide-react'
import { Dialog } from 'radix-ui'
import { useId, useRef, type KeyboardEvent } from 'react'
import { Link } from 'react-router'

import { Button } from '../../../components/ui/button.tsx'
import { cn } from '../../../lib/utils.ts'
import { PATHS } from '@financas/app-data/auth/domain/authStep.ts'
import { hrefForInsight } from '@financas/app-data/insights/domain/links.ts'
import { useLedgerGateway } from '@financas/app-data/ledger/session/useLedger.ts'
import { LENS_TEXTS, lensAiNote, lensHeadline } from '@financas/app-data/lens/domain/texts.ts'
import { useLens, type LensCache } from '@financas/app-data/lens/session/useLens.ts'

const BY_ID: ReadonlyMap<string, CatalogEntry> = new Map(CATALOG.map((e) => [e.id, e]))

/** A tela principal primeiro, depois as parecidas, só as que existem no catálogo. */
function resultEntries(answer: LensAnswer): { entry: CatalogEntry; main: boolean }[] {
  const ids = answer.match === null ? answer.alternatives : [answer.match, ...answer.alternatives]
  return ids.flatMap((id, index) => {
    const entry = BY_ID.get(id)
    return entry === undefined ? [] : [{ entry, main: index === 0 && answer.match !== null }]
  })
}

/** Leva o foco ao próximo item da lista com a seta, e volta ao campo no topo. */
function moveFocus(list: HTMLElement | null, input: HTMLInputElement | null, step: 1 | -1): void {
  if (list === null) return
  const items = [...list.querySelectorAll<HTMLElement>('[data-lens-item]')]
  if (items.length === 0) return
  const current = items.findIndex((el) => el === document.activeElement)
  const next = current + step
  if (next < 0) input?.focus()
  else items[Math.min(next, items.length - 1)]?.focus()
}

export function LensDialog({ cache, onNavigate }: { cache: LensCache; onNavigate: () => void }) {
  const gateway = useLedgerGateway()
  const { text, setText, view, ask } = useLens(gateway, cache)
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLUListElement>(null)
  const inputId = useId()
  const hintId = useId()

  const answer = view.answer
  const entries = answer === null ? [] : resultEntries(answer)
  const headline = answer === null ? null : lensHeadline(answer, BY_ID, view.byAi)
  const canAsk = text.trim() !== '' && !view.answered

  function onKeyDown(event: KeyboardEvent<HTMLElement>): void {
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      moveFocus(listRef.current, inputRef.current, 1)
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      moveFocus(listRef.current, inputRef.current, -1)
    }
  }

  return (
    <Dialog.Content
      onOpenAutoFocus={(event) => {
        event.preventDefault()
        inputRef.current?.focus()
      }}
      className={cn(
        'fixed inset-0 z-50 flex flex-col bg-background',
        'md:inset-auto md:top-[12vh] md:left-1/2 md:max-h-[min(36rem,76dvh)] md:w-[36rem] md:-translate-x-1/2 md:overflow-hidden md:rounded-2xl md:border md:border-border-strong md:bg-card md:shadow-2xl md:shadow-black',
      )}
      aria-describedby={hintId}
      onKeyDown={onKeyDown}
    >
      <Dialog.Title className="sr-only">{LENS_TEXTS.title}</Dialog.Title>
      <form
        className="flex items-center gap-2 border-b px-3 pt-[max(0.5rem,env(safe-area-inset-top))] pb-2"
        onSubmit={(event) => {
          event.preventDefault()
          void ask()
        }}
      >
        <Search aria-hidden className="size-5 shrink-0 text-muted-foreground" />
        <label htmlFor={inputId} className="sr-only">
          {LENS_TEXTS.inputLabel}
        </label>
        <input
          id={inputId}
          ref={inputRef}
          type="search"
          enterKeyHint="search"
          autoComplete="off"
          maxLength={300}
          value={text}
          placeholder={LENS_TEXTS.placeholder}
          onChange={(event) => {
            setText(event.target.value)
          }}
          className="h-11 min-w-0 flex-1 bg-transparent text-base text-foreground placeholder:text-muted-foreground focus-visible:outline-none"
        />
        <Dialog.Close asChild>
          <Button variant="ghost" size="icon" aria-label="Fechar">
            <X aria-hidden className="size-5" />
          </Button>
        </Dialog.Close>
      </form>

      <div className="flex flex-1 flex-col gap-3 overflow-y-auto px-4 py-4">
        <div aria-live="polite" className="flex flex-col gap-1 text-sm">
          {headline === null ? (
            <p id={hintId} className="text-muted-foreground">
              {LENS_TEXTS.empty}
            </p>
          ) : (
            <p id={hintId} className="font-medium text-foreground">
              {headline}
            </p>
          )}
          {view.aiError !== null && (
            <p className="text-muted-foreground">
              {lensAiNote(view.aiError)}
              {view.aiError === 'ai_off' && (
                <>
                  {' '}
                  <Link
                    to={`${PATHS.settings}#ia`}
                    onClick={onNavigate}
                    className="text-link underline-offset-4 hover:underline"
                  >
                    {LENS_TEXTS.aiSettings}
                  </Link>
                  .
                </>
              )}
            </p>
          )}
        </div>

        {entries.length > 0 && answer !== null && (
          <ul ref={listRef} aria-label={LENS_TEXTS.results} className="flex flex-col gap-2">
            {entries.map(({ entry, main }) => (
              <LensResult
                key={entry.id}
                entry={entry}
                main={main}
                href={hrefForInsight(
                  entry,
                  answer.period === null || !main ? {} : { periodo: answer.period },
                )}
                onNavigate={onNavigate}
              />
            ))}
          </ul>
        )}

        {canAsk && (
          <div className="mt-auto flex flex-col gap-1 pt-2">
            <Button
              type="button"
              variant="secondary"
              disabled={view.loading}
              onClick={() => {
                void ask()
              }}
            >
              {view.loading ? LENS_TEXTS.asking : LENS_TEXTS.askAi}
            </Button>
            <p className="text-center text-xs text-muted-foreground">{LENS_TEXTS.quota}</p>
          </div>
        )}
      </div>
    </Dialog.Content>
  )
}

function LensResult({
  entry,
  main,
  href,
  onNavigate,
}: {
  entry: CatalogEntry
  main: boolean
  href: string
  onNavigate: () => void
}) {
  const ready = entry.status === 'ready'
  return (
    <li
      className={cn(
        'flex items-center gap-3 rounded-xl border px-3 py-2',
        main ? 'border-border-strong bg-secondary' : 'bg-card',
      )}
    >
      <div
        className="flex min-w-0 flex-1 flex-col gap-0.5 rounded-md focus-visible:outline-2 focus-visible:outline-ring"
        {...(ready ? {} : { 'data-lens-item': '', tabIndex: -1 })}
      >
        <p className="flex flex-wrap items-center gap-2 text-sm font-medium text-foreground">
          {entry.title}
          {!ready && (
            <span className="rounded-full border px-2 py-0.5 text-xs font-normal text-muted-foreground">
              {LENS_TEXTS.soon}
            </span>
          )}
        </p>
        <p className="text-sm text-muted-foreground">{entry.summary}</p>
      </div>
      {ready && (
        <Button asChild size="sm" variant={main ? 'default' : 'outline'} className="shrink-0">
          <Link
            to={href}
            data-lens-item=""
            aria-label={`${LENS_TEXTS.open_} ${entry.title}`}
            onClick={onNavigate}
          >
            {LENS_TEXTS.open_}
          </Link>
        </Button>
      )}
    </li>
  )
}
