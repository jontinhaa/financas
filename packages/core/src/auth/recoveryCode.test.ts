import { describe, expect, it } from 'vitest'

import {
  formatRecoveryCode,
  normalizeRecoveryCode,
  RECOVERY_CODE_ALPHABET,
} from './recoveryCode.ts'

describe('normalizeRecoveryCode', () => {
  it('aceita o formato exibido', () => {
    expect(normalizeRecoveryCode('ABCD-2345-EFGH')).toBe('ABCD2345EFGH')
  })

  it('ignora espaços, hífens e caixa', () => {
    expect(normalizeRecoveryCode('  abcd 2345 efgh ')).toBe('ABCD2345EFGH')
    expect(normalizeRecoveryCode('abcd--2345-efgh')).toBe('ABCD2345EFGH')
  })

  it('recusa símbolos fora do alfabeto', () => {
    expect(normalizeRecoveryCode('ABCD-2345-EFG0')).toBeNull() // zero
    expect(normalizeRecoveryCode('ABCD-2345-EFGO')).toBeNull() // letra O
    expect(normalizeRecoveryCode('ABCD-2345-EFGI')).toBeNull()
    expect(normalizeRecoveryCode('ABCD-2345-EFGU')).toBeNull()
  })

  it('recusa tamanho errado e texto vazio', () => {
    expect(normalizeRecoveryCode('ABCD-2345-EFG')).toBeNull()
    expect(normalizeRecoveryCode('ABCD-2345-EFGHJ')).toBeNull()
    expect(normalizeRecoveryCode('')).toBeNull()
  })
})

describe('RECOVERY_CODE_ALPHABET', () => {
  it('tem 30 símbolos únicos, sem os ambíguos', () => {
    expect(new Set(RECOVERY_CODE_ALPHABET).size).toBe(30)
    for (const ambiguous of '01ILOU') expect(RECOVERY_CODE_ALPHABET).not.toContain(ambiguous)
  })
})

describe('formatRecoveryCode', () => {
  it('agrupa de 4 em 4', () => {
    expect(formatRecoveryCode('ABCD2345EFGH')).toBe('ABCD-2345-EFGH')
  })
})
