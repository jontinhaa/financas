import { SendHorizontal, X } from 'lucide-react'
import { Dialog } from 'radix-ui'
import { useEffect, useId, useRef, useState } from 'react'
import { Link } from 'react-router'

import { Button } from '../../../components/ui/button.tsx'
import { Input } from '../../../components/ui/input.tsx'
import { cn } from '../../../lib/utils.ts'
import { EntryPreview } from '../../assistant/ui/AskBox.tsx'
import { transactionPath } from '@financas/app-data/auth/domain/authStep.ts'
import {
  BUSY,
  FINANCIN_NAME,
  FINANCIN_TAGLINE,
  PRIVACY_NOTE,
  SUGGESTIONS,
} from '@financas/app-data/financin/domain/texts.ts'
import type { ChatMessage } from '@financas/app-data/financin/session/financinContext.ts'
import { useFinancin } from '@financas/app-data/financin/session/useFinancin.ts'
import { FinancinAvatar } from './FinancinAvatar.tsx'

/**
 * A janela de conversa (ADR 0021), dentro do Dialog do radix: foco preso no
 * chat enquanto aberto, Esc fecha e o foco volta ao botão. No celular ocupa a
 * tela; no PC é um painel no canto, como nos apps de banco.
 */
export function FinancinChat() {
  const { messages, busy, send, greet } = useFinancin()
  const [text, setText] = useState('')
  const inputId = useId()
  const endRef = useRef<HTMLDivElement>(null)
  // As sugestões ficam até a pessoa mandar a primeira mensagem.
  const onlyIntro = !messages.some((m) => m.from === 'user')

  useEffect(() => {
    greet()
  }, [greet])

  // Mensagem nova: rola até ela.
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' })
  }, [messages.length, busy])

  function submit(value: string) {
    if (value.trim() === '' || busy) return
    send(value)
    setText('')
  }

  return (
    <Dialog.Content
      aria-describedby={undefined}
      className={cn(
        'fixed inset-0 z-50 flex flex-col bg-background',
        'md:inset-auto md:right-6 md:bottom-6 md:h-[min(40rem,calc(100dvh-3rem))] md:w-[26rem] md:overflow-hidden md:rounded-2xl md:border md:border-border-strong md:bg-card md:shadow-2xl md:shadow-black',
      )}
    >
      <header className="flex items-center gap-3 border-b bg-card px-4 pt-[max(0.75rem,env(safe-area-inset-top))] pb-3">
        <FinancinAvatar />
        <div className="mr-auto flex flex-col">
          <Dialog.Title className="text-base leading-tight font-semibold">
            {FINANCIN_NAME}
          </Dialog.Title>
          <p className="text-xs text-muted-foreground">{FINANCIN_TAGLINE}</p>
        </div>
        <Dialog.Close asChild>
          <Button variant="ghost" size="icon" aria-label="Fechar o chat">
            <X aria-hidden />
          </Button>
        </Dialog.Close>
      </header>

      <div
        role="log"
        aria-live="polite"
        aria-label={`Conversa com o ${FINANCIN_NAME}`}
        className="flex flex-1 flex-col gap-3 overflow-y-auto px-4 py-4"
      >
        {messages.map((m) => (
          <Bubble key={m.id} message={m} />
        ))}
        {busy && (
          <div className="flex items-end gap-2">
            <FinancinAvatar className="size-7" />
            <p className="rounded-2xl rounded-bl-sm bg-muted px-3 py-2 text-sm text-muted-foreground">
              {BUSY}
            </p>
          </div>
        )}
        {onlyIntro && (
          <ul aria-label="Sugestões" className="flex flex-wrap gap-2 pl-9">
            {SUGGESTIONS.map((s) => (
              <li key={s}>
                <Button
                  variant="outline"
                  size="sm"
                  className="rounded-full"
                  onClick={() => {
                    submit(s)
                  }}
                >
                  {s}
                </Button>
              </li>
            ))}
          </ul>
        )}
        <div ref={endRef} />
      </div>

      <form
        onSubmit={(event) => {
          event.preventDefault()
          submit(text)
        }}
        className="flex flex-col gap-2 border-t bg-card px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]"
      >
        <div className="flex gap-2">
          <label htmlFor={inputId} className="sr-only">
            Mensagem para o {FINANCIN_NAME}
          </label>
          <Input
            id={inputId}
            value={text}
            maxLength={300}
            autoComplete="off"
            enterKeyHint="send"
            placeholder="Pergunte ou lance um gasto"
            onChange={(e) => {
              setText(e.target.value)
            }}
          />
          <Button
            type="submit"
            size="icon"
            aria-label="Enviar"
            disabled={busy || text.trim() === ''}
          >
            <SendHorizontal aria-hidden />
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">{PRIVACY_NOTE}</p>
      </form>
    </Dialog.Content>
  )
}

function Bubble({ message }: { message: ChatMessage }) {
  if (message.from === 'user') {
    return (
      <p className="ml-auto max-w-[85%] rounded-2xl rounded-br-sm bg-primary px-3 py-2 text-sm whitespace-pre-line text-primary-foreground">
        <span className="sr-only">Você: </span>
        {message.text}
      </p>
    )
  }
  return (
    <div className="flex max-w-[92%] items-end gap-2">
      <FinancinAvatar className="size-7" />
      <div className="flex min-w-0 flex-col gap-1 rounded-2xl rounded-bl-sm bg-muted px-3 py-2 text-sm">
        <span className="sr-only">{FINANCIN_NAME}: </span>
        {message.kind === 'text' ? (
          <>
            <p className="whitespace-pre-line">{message.text}</p>
            {message.note !== null && (
              <p className="text-xs text-muted-foreground">{message.note}</p>
            )}
            {message.actions.length > 0 && <Actions message={message} />}
          </>
        ) : (
          <EntryBubble message={message} />
        )}
      </div>
    </div>
  )
}

/** Os botões debaixo da resposta: a escolha da pergunta de volta ou a próxima pergunta. */
function Actions({ message }: { message: Extract<ChatMessage, { kind: 'text' }> }) {
  const { busy, pick } = useFinancin()
  return (
    <ul aria-label="Opções" className="flex flex-wrap gap-2 pt-1">
      {message.actions.map((action, index) => (
        <li key={`${String(index)}-${action.label}`}>
          <Button
            variant="outline"
            size="sm"
            className="h-auto min-h-9 rounded-full bg-background whitespace-normal"
            disabled={busy}
            onClick={() => {
              pick(message.id, index)
            }}
          >
            {action.label}
          </Button>
        </li>
      ))}
    </ul>
  )
}

function EntryBubble({ message }: { message: Extract<ChatMessage, { kind: 'entry' }> }) {
  const { saveEntry, discardEntry } = useFinancin()
  switch (message.status) {
    case 'saved':
      return (
        <p>
          Lançado: {message.entry.description}.{' '}
          {message.savedId !== null && (
            <Dialog.Close asChild>
              <Link
                to={transactionPath(message.savedId)}
                className="inline-flex min-h-11 items-center font-medium text-link underline-offset-4 hover:underline"
              >
                Editar
              </Link>
            </Dialog.Close>
          )}
        </p>
      )
    case 'discarded':
      return <p className="text-muted-foreground">Descartado, nada foi gravado.</p>
    case 'pending':
    case 'saving':
      return (
        <>
          <p>Confere antes de lançar:</p>
          <EntryPreview
            entry={message.entry}
            byAi={message.byAi}
            saving={message.status === 'saving'}
            saveError={message.error}
            onSave={() => {
              saveEntry(message.id)
            }}
            onDiscard={() => {
              discardEntry(message.id)
            }}
          />
        </>
      )
  }
}
