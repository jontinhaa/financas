import { statementSentence } from '@financas/app-data/card/domain/cardText.ts'
import type { StatementSummary } from '@financas/core'

import { onDay } from '../ledger/days.ts'

/** O estado e o valor já estão no cartão: aqui, só as datas e o próximo passo. */
export function statementLine(statement: StatementSummary, today: string): string {
  const due = onDay(statement.dueOn, today)
  switch (statement.status) {
    case 'open':
      return `Fecha ${onDay(statement.closesOn, today)} e vence ${due}.`
    case 'closed':
      return `Vence ${due}.`
    case 'overdue':
      return `Venceu ${due}. Pague para não acumular juros.`
    default:
      return statementSentence(statement)
  }
}
