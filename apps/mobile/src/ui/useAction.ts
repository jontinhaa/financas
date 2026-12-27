/** Uma gravação por vez, com aviso no fim e, quando dá, o "Desfazer". */
import {
  LEDGER_ERROR_MESSAGES,
  type LedgerErrorCode,
} from '@financas/app-data/ledger/domain/errors.ts'
import { useRef, useState } from 'react'

import { haptic } from './haptics.ts'
import { useToast } from './Toast.tsx'

type Outcome = { ok: true } | { ok: false; error: LedgerErrorCode }

export function useAction() {
  const toast = useToast()
  const busy = useRef(false)
  const [saving, setSaving] = useState(false)

  const run = async (
    work: () => Promise<Outcome>,
    text: string,
    undo?: () => Promise<Outcome>,
  ): Promise<boolean> => {
    if (busy.current) return false
    busy.current = true
    setSaving(true)
    const result = await work()
    busy.current = false
    setSaving(false)
    if (!result.ok) {
      haptic.reject()
      toast({ tone: 'problem', text: LEDGER_ERROR_MESSAGES[result.error] })
      return false
    }
    haptic.done()
    toast({
      text,
      ...(undo !== undefined && {
        undo: () => {
          void undo().then((undone) => {
            if (!undone.ok) toast({ tone: 'problem', text: LEDGER_ERROR_MESSAGES[undone.error] })
          })
        },
      }),
    })
    return true
  }

  return { run, saving }
}
