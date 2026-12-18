import { describe, expect, it, vi } from 'vitest'

import { FakeLedgerGateway } from '../../../test/fakeLedgerGateway.ts'
import {
  isReadMethod,
  ledgerWriteVersion,
  subscribeLedgerWrites,
  trackLedgerWrites,
} from './ledgerWrites.ts'

describe('trackLedgerWrites', () => {
  it('leitura não mexe no contador; gravação mexe, deu certo ou não', async () => {
    const gateway = trackLedgerWrites(new FakeLedgerGateway())
    const listener = vi.fn()
    const stop = subscribeLedgerWrites(listener)
    const before = ledgerWriteVersion()
    await gateway.listAccounts()
    await gateway.listInsightRows()
    expect(ledgerWriteVersion()).toBe(before)
    await gateway.deleteTransaction('não-existe')
    expect(ledgerWriteVersion()).toBe(before + 1)
    expect(listener).toHaveBeenCalledTimes(1)
    stop()
  })

  it('separa leitura de gravação pelo começo do nome', () => {
    for (const name of [
      'listAccounts',
      'getTransaction',
      'countPendingReview',
      'firstTransactionDate',
      'hashSeriesKey',
      'interpretWithAi',
    ]) {
      expect(isReadMethod(name)).toBe(true)
    }
    for (const name of [
      'createTransaction',
      'setBudget',
      'deleteImport',
      'importTransactions',
      'confirmReview',
      'markCardPayment',
      'learnRules',
      'settleReimbursement',
      'dismissAlert',
    ]) {
      expect(isReadMethod(name)).toBe(false)
    }
  })
})
