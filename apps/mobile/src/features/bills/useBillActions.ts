/** Gravar uma conta ou um "paguei", avisar e poder voltar atrás. */
import { hashedKey, type BillQuestion } from '@financas/app-data/bills/session/loadBills.ts'
import type { Transaction } from '@financas/app-data/ledger/domain/types.ts'
import { useLedgerGateway } from '@financas/app-data/ledger/session/useLedger.ts'
import type { Bill, BillDue, BillPaymentStatus } from '@financas/core'
import { useAction } from '../../ui/useAction.ts'

export function useBillActions() {
  const gateway = useLedgerGateway()
  const { run, saving } = useAction()

  const answer = (
    due: BillDue,
    status: BillPaymentStatus,
    transactionId: string | null,
    text: string,
  ) =>
    run(
      () =>
        gateway.saveBillPayment({
          billId: due.bill.id,
          dueOn: due.dueOn,
          status,
          transactionId,
        }),
      text,
      () => gateway.deleteBillPayment(due.bill.id, due.dueOn),
    )

  /** A pessoa mostrou qual cobrança paga a conta: da próxima vez o app reconhece sozinho. */
  const payWith = async (due: BillDue, t: Transaction) => {
    const done = await answer(due, 'paid', t.id, `${due.bill.name}: paga.`)
    if (!done || due.bill.seriesKey !== null || t.bankDescription === null) return done
    const key = await hashedKey(gateway, t.description)
    if (key.ok && key.value !== null) await gateway.saveBill({ ...due.bill, seriesKey: key.value })
    return done
  }

  /** "É esta a conta?": o sim liga as duas; o não fica guardado e não pergunta de novo. */
  const settle = ({ bill, label, hash }: BillQuestion, same: boolean) =>
    run(
      () =>
        gateway.saveBill(
          same
            ? { ...bill, seriesKey: hash }
            : { ...bill, otherSeries: [...(bill.otherSeries ?? []), hash] },
        ),
      same ? `Certo: “${label}” é ${bill.name}.` : 'Certo, são contas diferentes.',
      () => gateway.saveBill(bill),
    )

  const save = (bill: Bill, isNew: boolean) =>
    run(
      () => gateway.saveBill(bill),
      isNew ? `${bill.name} entrou nas suas contas.` : 'Conta atualizada.',
      isNew ? () => gateway.deleteBill(bill.id) : undefined,
    )

  const remove = (bill: Bill) =>
    run(
      () => gateway.deleteBill(bill.id),
      `${bill.name} saiu das contas. Os lançamentos ficam.`,
      () => gateway.saveBill(bill),
    )

  return { saving, run, answer, payWith, settle, save, remove }
}
