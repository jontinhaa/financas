import { LEDGER_ERROR_MESSAGES } from '@financas/app-data/ledger/domain/errors.ts'
import type { Transaction } from '@financas/app-data/ledger/domain/types.ts'
import { useLedgerGateway } from '@financas/app-data/ledger/session/useLedger.ts'
import { isPendingId } from '@financas/app-data/offline/queue.ts'
import { useCallback } from 'react'

import { haptic } from '../../ui/haptics.ts'
import { useToast } from '../../ui/Toast.tsx'
import { useLocalLedger } from '../sync/LedgerDoor.tsx'

/**
 * Excluir some da tela na hora e só vale depois do prazo do "Desfazer"
 * (falha L). Fechou o app antes: nada foi apagado.
 */
export function useDeleteEntry() {
  const gateway = useLedgerGateway()
  const ledger = useLocalLedger()
  const toast = useToast()
  return useCallback(
    async (t: Transaction, wholePurchase = false) => {
      const ids = [t.id]
      if (t.transferId !== null || (wholePurchase && t.installment !== null)) {
        // As outras linhas que saem junto: a outra ponta, ou as outras parcelas.
        const rows =
          t.transferId !== null
            ? await gateway.listMonthTransactions(t.occurredOn.slice(0, 7))
            : await gateway.listAccountTransactions([t.accountId])
        if (rows.ok) {
          for (const row of rows.value) {
            const together =
              t.transferId !== null
                ? row.transferId === t.transferId
                : row.installment?.groupId === t.installment?.groupId
            if (together && row.id !== t.id) ids.push(row.id)
          }
        }
      }
      const run = () =>
        wholePurchase && t.installment !== null
          ? gateway.deleteInstallmentGroup(t.installment.groupId)
          : gateway.deleteTransaction(t.id)
      const problem = (error: keyof typeof LEDGER_ERROR_MESSAGES) => {
        haptic.reject()
        toast({ tone: 'problem', text: `Não excluiu. ${LEDGER_ERROR_MESSAGES[error]}` })
      }
      haptic.tap()
      // Ainda não subiu: sai da fila agora, antes que suba.
      if (isPendingId(t.id)) {
        const removed = await run()
        if (removed.ok) toast({ text: `${t.description} excluído.` })
        else problem(removed.error)
        return
      }
      const held = ledger.holdDelete(ids)
      toast({
        text:
          t.transferId !== null
            ? 'Transferência excluída.'
            : wholePurchase
              ? `${t.description}: todas as parcelas excluídas.`
              : `${t.description} excluído.`,
        undo: held.undo,
        onEnd: () => {
          void run().then((removed) => {
            if (removed.ok) return
            held.undo()
            problem(removed.error)
          })
        },
      })
    },
    [gateway, ledger, toast],
  )
}
