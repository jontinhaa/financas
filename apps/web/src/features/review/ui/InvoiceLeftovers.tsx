import {
  answeredText,
  leftoverText,
  leftoverTitle,
  unreadText,
  type InvoiceAnswer,
  type InvoiceLeftovers as Leftovers,
  type InvoiceLine,
} from '@financas/app-data/review/leftovers.ts'
import type { LedgerErrorCode, LedgerResult } from '@financas/app-data/ledger/domain/errors.ts'
import { useLedgerGateway } from '@financas/app-data/ledger/session/useLedger.ts'
import { formatShortDay } from '@financas/app-data/lib/format.ts'
import { useCallback, useState } from 'react'

import { Alert } from '../../../components/ui/alert.tsx'
import { Button } from '../../../components/ui/button.tsx'
import { Card, CardContent } from '../../../components/ui/card.tsx'
import { useOnline } from '../../../lib/useOnline.ts'
import { Amount } from '../../ledger/ui/Amount.tsx'
import { LedgerError } from '../../ledger/ui/LedgerError.tsx'

/** Linhas da fatura do Inter que esperam a pessoa (ADR 0051): não somam até ela responder. */
export function InvoiceLeftovers({ left, onChange }: { left: Leftovers; onChange: () => void }) {
  const gateway = useLedgerGateway()
  const online = useOnline()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<LedgerErrorCode | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const focusNotice = useCallback((el: HTMLDivElement | null) => {
    el?.focus()
  }, [])

  async function run(action: () => Promise<LedgerResult<void>>, text: string) {
    setBusy(true)
    setError(null)
    setNotice(null)
    const outcome = await action()
    setBusy(false)
    if (!outcome.ok) {
      setError(outcome.error)
      return
    }
    setNotice(text)
    onChange()
  }

  if (left.lines.length + left.unread.length === 0 && notice === null) return null
  const disabled = busy || !online
  return (
    <section aria-labelledby="da-fatura" className="flex flex-col gap-3">
      <h2 id="da-fatura" className="text-lg font-semibold tracking-tight">
        Da fatura do Inter
      </h2>
      {notice !== null && (
        <Alert ref={focusNotice} tabIndex={-1} className="focus:outline-none">
          {notice}
        </Alert>
      )}
      <LedgerError code={error} />
      {left.unread.map((invoice) => (
        <Alert key={invoice.msg} variant="warning" className="flex flex-col items-start gap-2">
          <span>{unreadText(invoice)}</span>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={disabled}
            onClick={() => void run(() => gateway.checkInvoice(invoice.msg), 'Certo.')}
          >
            Já conferi
          </Button>
        </Alert>
      ))}
      {left.lines.length > 0 && (
        <ul className="flex flex-col gap-3">
          {left.lines.map((line) => (
            <li key={`${line.msg}:${String(line.order)}`}>
              <Line
                line={line}
                disabled={disabled}
                onAnswer={(answer) =>
                  void run(
                    () => gateway.settleInvoiceLine(line, answer, line.twin?.id),
                    answeredText(line, answer),
                  )
                }
              />
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

function Line({
  line,
  disabled,
  onAnswer,
}: {
  line: InvoiceLine
  disabled: boolean
  onAnswer: (answer: InvoiceAnswer) => void
}) {
  const title = leftoverTitle(line)
  const options =
    line.twin === null
      ? ([
          ['Lançar', 'post'],
          ['Deixar de fora', 'skip'],
        ] as const)
      : ([
          ['É a mesma', 'same'],
          ['É outra', 'post'],
        ] as const)
  return (
    <Card>
      <CardContent className="flex flex-col gap-3 pt-4">
        <div className="flex items-start gap-3">
          <div className="flex min-w-0 flex-1 flex-col">
            <span className="font-medium break-words">{title}</span>
            {line.occurredOn !== null && (
              <span className="text-sm text-muted-foreground">
                {formatShortDay(line.occurredOn)}
              </span>
            )}
          </div>
          <Amount cents={line.amountCents} className="shrink-0 font-medium" />
        </div>
        <p className="text-sm">{leftoverText(line)}</p>
        <div className="flex flex-wrap gap-2">
          {options.map(([name, answer], index) => (
            <Button
              key={answer}
              type="button"
              disabled={disabled}
              variant={index === 0 ? 'default' : 'outline'}
              aria-label={`${name}: ${title}`}
              onClick={() => {
                onAnswer(answer)
              }}
            >
              {name}
            </Button>
          ))}
        </div>
      </CardContent>
    </Card>
  )
}
