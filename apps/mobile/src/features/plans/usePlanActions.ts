/** Gravar um plano, avisar e poder voltar atrás: o mesmo caminho em todas as telas. */
import { LEDGER_ERROR_MESSAGES } from '@financas/app-data/ledger/domain/errors.ts'
import { useLedgerGateway } from '@financas/app-data/ledger/session/useLedger.ts'
import { fieldsOf } from '@financas/app-data/plans/session/loadPlans.ts'
import type { PlanInput, WishStatus } from '@financas/core'
import { useCallback, useRef, useState } from 'react'

import { haptic } from '../../ui/haptics.ts'
import { useToast } from '../../ui/Toast.tsx'

export function usePlanActions() {
  const gateway = useLedgerGateway()
  const toast = useToast()
  const [saving, setSaving] = useState(false)
  const busy = useRef(false)

  /** Uma gravação por vez; devolve a mensagem do que deu errado, ou null. */
  const once = useCallback(
    async (
      work: () => Promise<{ ok: true } | { ok: false; error: keyof typeof LEDGER_ERROR_MESSAGES }>,
    ) => {
      if (busy.current) return 'Ainda estou salvando.'
      busy.current = true
      setSaving(true)
      const result = await work()
      busy.current = false
      setSaving(false)
      if (result.ok) {
        haptic.done()
        return null
      }
      haptic.reject()
      return LEDGER_ERROR_MESSAGES[result.error]
    },
    [],
  )

  const save = useCallback(
    (plan: PlanInput, { isNew = false }: { isNew?: boolean } = {}) =>
      once(async () => {
        const wish = {
          id: plan.id,
          title: plan.title.trim(),
          amountCents: plan.price?.cents ?? 0,
        }
        if (wish.title === '' || wish.amountCents <= 0) return { ok: false, error: 'invalid_input' }
        const saved = await (isNew
          ? gateway.createPlan(wish, fieldsOf(plan))
          : gateway.updatePlan(wish, fieldsOf(plan)))
        if (saved.ok && !saved.value.details) {
          toast({
            tone: 'problem',
            text: 'Guardei o nome e o preço. O resto passa a ficar guardado quando o servidor atualizar.',
          })
        }
        return saved
      }),
    [gateway, once, toast],
  )

  const decide = useCallback(
    async (id: string, status: Extract<WishStatus, 'bought' | 'gave_up'>, text: string) => {
      const problem = await once(() => gateway.setWishStatus(id, status))
      if (problem !== null) {
        toast({ tone: 'problem', text: problem })
        return false
      }
      toast({
        text,
        undo: () => {
          void gateway.setWishStatus(id, 'still_want').then((undone) => {
            if (!undone.ok) toast({ tone: 'problem', text: LEDGER_ERROR_MESSAGES[undone.error] })
          })
        },
      })
      return true
    },
    [gateway, once, toast],
  )

  return { saving, save, decide, once }
}
