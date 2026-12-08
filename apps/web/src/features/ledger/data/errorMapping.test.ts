import { describe, expect, it } from 'vitest'

import { mapLedgerError } from './errorMapping.ts'

describe('mapLedgerError', () => {
  it('sem código é falha de rede', () => {
    expect(mapLedgerError({ code: '' })).toBe('network')
    expect(mapLedgerError({})).toBe('network')
  })

  it('único e chave estrangeira dependem da operação', () => {
    expect(mapLedgerError({ code: '23505' }, { duplicate: 'duplicate_account' })).toBe(
      'duplicate_account',
    )
    expect(mapLedgerError({ code: '23505' })).toBe('invalid_input')
    expect(mapLedgerError({ code: '23503' }, { foreignKey: 'account_has_transactions' })).toBe(
      'account_has_transactions',
    )
    expect(mapLedgerError({ code: '23503' })).toBe('not_found')
  })

  it('lê o motivo do trigger de categorias na mensagem', () => {
    expect(mapLedgerError({ code: '23514', message: 'category_depth' })).toBe('category_depth')
    expect(mapLedgerError({ code: '23514', message: 'category_kind' })).toBe('category_kind')
    expect(mapLedgerError({ code: '23514', message: 'outro check' })).toBe('invalid_input')
  })

  it('lê o motivo das funções de importação, revisão e tags', () => {
    expect(mapLedgerError({ code: '23514', message: 'too_many_tags' })).toBe('too_many_tags')
    expect(mapLedgerError({ code: '23514', message: 'transfer_unbalanced' })).toBe(
      'transfer_unbalanced',
    )
    expect(mapLedgerError({ code: '22023', message: 'merge_mismatch' })).toBe('merge_mismatch')
    expect(mapLedgerError({ code: '22023', message: 'card_payment_mismatch' })).toBe(
      'card_payment_mismatch',
    )
    expect(mapLedgerError({ code: '22023', message: 'import_rows' })).toBe('invalid_input')
    expect(mapLedgerError({ code: '0A000', message: 'import_credit_card' })).toBe(
      'credit_card_import',
    )
    expect(mapLedgerError({ code: '0A000', message: 'outra coisa' })).toBe('unknown')
    expect(mapLedgerError({ code: 'P0002', message: 'import_account' })).toBe('not_found')
  })

  it('id que nem é uuid, na leitura por id, é item que não existe', () => {
    expect(mapLedgerError({ code: '22P02' }, { malformed: 'not_found' })).toBe('not_found')
  })

  it.each([
    ['22P02', 'invalid_input'],
    ['PGRST301', 'session_expired'],
    ['PGRST303', 'session_expired'],
    ['PGRST116', 'not_found'],
    ['42501', 'insufficient_aal'],
    ['PT429', 'rate_limited'],
    ['XX000', 'unknown'],
  ])('%s → %s', (code, expected) => {
    expect(mapLedgerError({ code })).toBe(expected)
  })
})
