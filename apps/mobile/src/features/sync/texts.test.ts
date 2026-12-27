import type { LedgerSyncStatus } from '@financas/app-data/offline/offlineLedgerGateway.ts'
import type { PendingEntry } from '@financas/app-data/offline/queue.ts'

import { momentText, syncNote } from './texts.ts'

const NOW = new Date('2026-12-24T18:00:00Z')
const base: LedgerSyncStatus = {
  hasCopy: true,
  offline: false,
  syncing: false,
  syncedAt: '2026-12-24T17:32:00Z',
  pending: [],
  waitingBills: 0,
}
const entry: PendingEntry = {
  key: 'k',
  action: {
    kind: 'transaction',
    input: {
      accountId: 'a',
      categoryId: null,
      amountCents: -100,
      occurredOn: '2026-12-24',
      description: 'x',
    },
    tagIds: [],
  },
  createdAt: '2026-12-24T17:50:00Z',
  attempts: 1,
  refused: null,
  cancelled: false,
}

describe('recado da sincronização', () => {
  it('fica calado quando está tudo em dia', () => {
    expect(syncNote(base, NOW)).toBeNull()
    expect(syncNote({ ...base, pending: [entry] }, NOW)).toBeNull()
  })

  it('diz de quando são os dados e quantos esperam', () => {
    expect(syncNote({ ...base, offline: true, pending: [entry, entry] }, NOW)?.text).toBe(
      'Sem internet, dados de 14:32 · 2 aguardando envio',
    )
    expect(syncNote({ ...base, pending: [{ ...entry, attempts: 3 }] }, NOW)?.text).toBe(
      '1 aguardando envio',
    )
    // Conta marcada como paga também espera.
    expect(syncNote({ ...base, offline: true, waitingBills: 1 }, NOW)?.text).toContain(
      '1 aguardando envio',
    )
  })

  it('recusa vem antes de tudo', () => {
    const refused = { ...entry, refused: 'not_found' as const }
    expect(syncNote({ ...base, offline: true, pending: [refused] }, NOW)).toEqual({
      tone: 'warning',
      text: 'Um lançamento não foi aceito',
    })
  })

  it('usa o dia de Belém', () => {
    expect(momentText('2026-12-24T01:10:00Z', NOW)).toBe('ontem, 22:10')
    expect(momentText('2026-12-21T17:00:00Z', NOW)).toBe('21 de dez., 14:00')
  })
})
