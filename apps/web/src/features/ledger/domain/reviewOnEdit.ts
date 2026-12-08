/**
 * O que salvar a edição de um lançamento importado ensina ao app.
 *
 * - Pendente de revisão: salvar já é revisar. Confirma e aprende a regra.
 * - Já revisado e com categoria trocada: aprende a correção.
 * A chave da regra sai da descrição ORIGINAL do banco: é ela que volta na
 * próxima importação, não o texto que a pessoa digitou por cima.
 */
import { ruleKeyOf } from '@financas/core'

import type { ReviewConfirmation, RuleLesson, Transaction, TransactionInput } from './types.ts'

export type EditFollowUp =
  | { kind: 'confirm'; confirmation: ReviewConfirmation }
  | { kind: 'learn'; lesson: RuleLesson }
  | { kind: 'none' }

export function followUpOfEdit(before: Transaction, after: TransactionInput): EditFollowUp {
  if (before.source !== 'import') return { kind: 'none' }
  const bankText = before.bankDescription ?? before.description
  const pattern = after.categoryId === null ? null : ruleKeyOf(bankText)
  if (before.status === 'pending_review') {
    return {
      kind: 'confirm',
      confirmation: { id: before.id, categoryId: after.categoryId, pattern },
    }
  }
  if (pattern === null || after.categoryId === null || after.categoryId === before.categoryId) {
    return { kind: 'none' }
  }
  return { kind: 'learn', lesson: { pattern, categoryId: after.categoryId } }
}
