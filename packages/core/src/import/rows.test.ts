import { describe, expect, it } from 'vitest'

import { DESCRIPTION_MAX_LENGTH, MAX_AMOUNT_CENTS } from '../ledger/transaction.ts'
import { cleanDescription, EMPTY_DESCRIPTION, toStatementRow } from './rows.ts'

describe('cleanDescription', () => {
  it('junta espaços e tira as pontas', () => {
    expect(cleanDescription('  Pix   enviado \t Ana ')).toBe('Pix enviado Ana')
  })

  it('vazia vira o texto padrão', () => {
    expect(cleanDescription('   ')).toBe(EMPTY_DESCRIPTION)
  })

  it('corta no limite do banco', () => {
    expect(cleanDescription('a'.repeat(250))).toHaveLength(DESCRIPTION_MAX_LENGTH)
  })

  it('não parte um emoji ao meio no corte', () => {
    const text = `${'a'.repeat(DESCRIPTION_MAX_LENGTH - 1)}😀fim`
    const clean = cleanDescription(text)
    expect(clean).toBe('a'.repeat(DESCRIPTION_MAX_LENGTH - 1))
  })
})

describe('toStatementRow', () => {
  it('aceita linha válida', () => {
    expect(toStatementRow(1, '2026-11-01', -100, 'x')).toEqual({
      occurredOn: '2026-11-01',
      amountCents: -100,
      description: 'x',
    })
  })

  it.each([
    [null, -100, 'invalid_date'],
    ['2026-02-30', -100, 'invalid_date'],
    ['1999-12-31', -100, 'date_too_old'],
    ['2026-11-01', null, 'invalid_amount'],
    ['2026-11-01', 0, 'zero_amount'],
    ['2026-11-01', MAX_AMOUNT_CENTS + 1, 'amount_too_large'],
  ])('%s / %s → %s', (date, amount, reason) => {
    expect(toStatementRow(7, date, amount, 'x')).toEqual({ line: 7, reason })
  })
})
