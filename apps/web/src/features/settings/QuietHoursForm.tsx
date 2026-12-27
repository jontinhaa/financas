import { useState } from 'react'

import { Button } from '../../components/ui/button.tsx'
import { Input } from '../../components/ui/input.tsx'
import { Label } from '../../components/ui/label.tsx'
import {
  LEDGER_ERROR_MESSAGES,
  type LedgerErrorCode,
} from '@financas/app-data/ledger/domain/errors.ts'
import { useLedgerGateway } from '@financas/app-data/ledger/session/useLedger.ts'

const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/

/**
 * Horário de silêncio dos avisos no Telegram (fatia 7b). Aviso que nasce no
 * silêncio espera e chega junto com os outros, num resumo, quando ele acaba.
 */
export function QuietHoursForm({
  start,
  end,
  onSaved,
}: {
  start: string
  end: string
  onSaved: () => void
}) {
  const gateway = useLedgerGateway()
  const [from, setFrom] = useState(start)
  const [until, setUntil] = useState(end)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<LedgerErrorCode | null>(null)
  const [saved, setSaved] = useState(false)

  const valid = CLOCK.test(from) && CLOCK.test(until)
  const changed = from !== start || until !== end

  return (
    <form
      className="flex flex-col gap-3"
      aria-labelledby="silencio-titulo"
      onSubmit={(event) => {
        event.preventDefault()
        if (!valid) return
        setBusy(true)
        setError(null)
        setSaved(false)
        void gateway.setTelegramQuietHours(from, until).then((outcome) => {
          setBusy(false)
          if (!outcome.ok) {
            setError(outcome.error)
            return
          }
          setSaved(true)
          onSaved()
        })
      }}
    >
      <div className="flex flex-col gap-1">
        <p id="silencio-titulo" className="text-sm font-medium">
          Horário de silêncio
        </p>
        <p className="text-sm text-muted-foreground">
          Nesse horário, os avisos dos vigias esperam e chegam juntos quando ele acaba. Início igual
          ao fim desliga o silêncio.
        </p>
      </div>
      <div className="flex flex-wrap gap-3">
        <div className="flex flex-col gap-1">
          <Label htmlFor="silencio-inicio">Das</Label>
          <Input
            id="silencio-inicio"
            type="time"
            required
            className="w-32"
            value={from}
            onChange={(event) => {
              setFrom(event.target.value)
              setSaved(false)
            }}
          />
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor="silencio-fim">Até</Label>
          <Input
            id="silencio-fim"
            type="time"
            required
            className="w-32"
            value={until}
            onChange={(event) => {
              setUntil(event.target.value)
              setSaved(false)
            }}
          />
        </div>
      </div>
      <div>
        <Button type="submit" variant="outline" disabled={busy || !valid || !changed}>
          {busy ? 'Salvando…' : 'Salvar horário'}
        </Button>
      </div>
      {saved && (
        <p role="status" className="text-sm text-muted-foreground">
          Horário salvo.
        </p>
      )}
      {error !== null && (
        <p role="alert" className="text-sm text-destructive">
          {LEDGER_ERROR_MESSAGES[error]}
        </p>
      )}
    </form>
  )
}
