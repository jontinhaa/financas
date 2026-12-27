/**
 * Tradução dos erros do PostgREST para os códigos de contas, categorias e
 * lançamentos. Lugar único: a interface nunca vê código cru do banco.
 */
import type { LedgerErrorCode } from '../domain/errors.ts'

export interface DataError {
  code?: string | undefined
  message?: string | undefined
}

export interface ErrorContext {
  /** O que um 23505 (único) quer dizer nesta operação. */
  duplicate?: LedgerErrorCode
  /** O que um 23503 (chave estrangeira) quer dizer nesta operação. */
  foreignKey?: LedgerErrorCode
  /** O que um 22P02 (texto inválido para o tipo) quer dizer: na leitura por id, "não existe". */
  malformed?: LedgerErrorCode
}

export function mapLedgerError(error: DataError, context: ErrorContext = {}): LedgerErrorCode {
  switch (error.code) {
    // O supabase-js devolve código vazio quando a requisição nem chegou (rede).
    case '':
    case undefined:
      return 'network'
    case '23505':
      return context.duplicate ?? 'invalid_input'
    case '23503':
      return context.foreignKey ?? 'not_found'
    case '23514':
      // Trigger da árvore de categorias: o código vem na mensagem.
      if (error.message === 'category_depth') return 'category_depth'
      if (error.message === 'category_kind') return 'category_kind'
      if (error.message === 'too_many_tags') return 'too_many_tags'
      if (error.message === 'transfer_unbalanced') return 'transfer_unbalanced'
      if (error.message === 'shared_import') return 'shared_import'
      if (error.message === 'reimbursement_over_expense') return 'reimbursement_over_expense'
      if (error.message === 'reimbursement_over_income') return 'reimbursement_over_income'
      return 'invalid_input'
    case '22P02': // texto inválido para o tipo (uuid, date)
      return context.malformed ?? 'invalid_input'
    case '22023': // parâmetro inválido nas funções de importação e revisão
      if (error.message === 'merge_mismatch') return 'merge_mismatch'
      if (error.message === 'card_payment_mismatch') return 'card_payment_mismatch'
      return 'invalid_input'
    case '0A000': // fatura de cartão fora do OFX
      return error.message === 'import_credit_card' ? 'credit_card_import' : 'unknown'
    case 'P0002': // conta ou lançamento que a pessoa não enxerga
      return 'not_found'
    case '22003': // número fora da faixa
    case '23502': // campo obrigatório vazio
      return 'invalid_input'
    case 'PGRST116': // .single() sem linha
      return 'not_found'
    // 42501: a RLS ou um GRANT recusou. No app, quase sempre é sessão sem 2FA.
    case '42501':
      return 'insufficient_aal'
    // JWT vencido ou inválido: só entrando de novo.
    case 'PGRST301':
    case 'PGRST303':
      return 'session_expired'
    // Tabela, coluna ou função que o banco ainda não tem.
    case '42P01':
    case '42703':
    case 'PGRST202':
    case 'PGRST204':
    case 'PGRST205':
      return 'not_available'
    case 'PT429':
      return 'rate_limited'
    default:
      return 'unknown'
  }
}
