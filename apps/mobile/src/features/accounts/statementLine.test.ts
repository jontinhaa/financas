import type { StatementSummary } from '@financas/core'

import { dayLabel } from '../ledger/days.ts'
import { statementLine } from './statementLine.ts'

const statement = (status: StatementSummary['status']) =>
  ({ status, dueOn: '2027-01-05', closesOn: '2026-12-28' }) as StatementSummary

describe('datas do cartão e do lançamento', () => {
  it('sem zero à esquerda e sem ponto dobrado', () => {
    expect(statementLine(statement('open'), '2026-12-24')).toBe(
      'Fecha em 28 de dez e vence em 5 de jan.',
    )
    expect(statementLine(statement('closed'), '2027-01-05')).toBe('Vence hoje.')
    expect(statementLine(statement('overdue'), '2027-01-06')).toBe(
      'Venceu ontem. Pague para não acumular juros.',
    )
  })

  it('dia por extenso com maiúscula e sem "-feira"', () => {
    expect(dayLabel('2026-12-24', '2026-12-24')).toBe('Hoje, 24 de dezembro')
    expect(dayLabel('2026-12-23', '2026-12-24')).toBe('Ontem, 23 de dezembro')
    expect(dayLabel('2026-12-21', '2026-12-24')).toBe('Segunda, 21 de dezembro')
    expect(dayLabel('2026-12-19', '2026-12-24')).toBe('Sábado, 19 de dezembro')
  })
})
