import type { StatementSummary } from '@financas/core'
import { describe, expect, it } from 'vitest'

import { statementSentence } from './cardText.ts'

const statement = (status: StatementSummary['status']) =>
  ({
    status,
    opensOn: '2026-11-28',
    closesOn: '2026-12-28',
    dueOn: '2027-01-05',
    totalCents: 1000,
    remainingCents: 1000,
  }) as StatementSummary

describe('statementSentence', () => {
  it('nunca termina com dois pontos finais por causa do mês abreviado', () => {
    expect(statementSentence(statement('open'))).toBe('Aberta até 28 de dez. Vence em 05 de jan.')
    for (const status of ['future', 'open', 'closed', 'overdue', 'paid'] as const) {
      expect(statementSentence(statement(status))).not.toContain('..')
    }
  })
})
