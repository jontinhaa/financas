import { useEffect, useRef, useState } from 'react'

import { Button } from '../../../components/ui/button.tsx'
import { useOnline } from '../../../lib/useOnline.ts'

/**
 * Ação que não tem volta em dois passos, na própria tela (sem pop-up): o
 * primeiro clique mostra a pergunta, o segundo executa. O foco vai para a
 * confirmação, para quem usa teclado ou leitor de tela seguir junto.
 */
export function ConfirmAction({
  label,
  accessibleLabel,
  question,
  confirmLabel,
  onConfirm,
}: {
  label: string
  /** Nome para leitor de tela quando o rótulo visível é curto; comece pelo rótulo. */
  accessibleLabel?: string
  question: string
  confirmLabel: string
  onConfirm: () => Promise<void>
}) {
  const [asking, setAsking] = useState(false)
  const [running, setRunning] = useState(false)
  const online = useOnline()
  const confirmRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (asking) confirmRef.current?.focus()
  }, [asking])

  if (!asking) {
    return (
      <Button
        type="button"
        variant="outline"
        className="text-destructive"
        {...(accessibleLabel === undefined ? {} : { 'aria-label': accessibleLabel })}
        onClick={() => {
          setAsking(true)
        }}
      >
        {label}
      </Button>
    )
  }

  return (
    <div
      role="group"
      aria-label={accessibleLabel ?? label}
      className="flex w-full flex-col gap-3 rounded-lg border border-destructive/40 bg-destructive-soft p-4"
    >
      <p className="text-sm">{question}</p>
      <div className="flex flex-wrap gap-2">
        <Button
          ref={confirmRef}
          type="button"
          variant="destructive"
          disabled={running || !online}
          onClick={() => {
            setRunning(true)
            void onConfirm().finally(() => {
              setRunning(false)
              setAsking(false)
            })
          }}
        >
          {running ? 'Aguarde…' : confirmLabel}
        </Button>
        <Button
          type="button"
          variant="ghost"
          onClick={() => {
            setAsking(false)
          }}
        >
          Cancelar
        </Button>
      </div>
    </div>
  )
}
