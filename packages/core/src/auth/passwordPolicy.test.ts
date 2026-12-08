import { describe, expect, it } from 'vitest'

import { passwordIssues, passwordSchema, PASSWORD_MIN_LENGTH } from './passwordPolicy.ts'

describe('passwordIssues', () => {
  it('aceita senha com 12+ caracteres, minúscula, maiúscula e dígito', () => {
    expect(passwordIssues('Cafe-com-Pao-2026')).toEqual([])
  })

  it('aponta cada regra que falta', () => {
    expect(passwordIssues('curta')).toEqual(['too_short', 'missing_uppercase', 'missing_digit'])
    expect(passwordIssues('tudominusculo123')).toEqual(['missing_uppercase'])
    expect(passwordIssues('TUDOMAIUSCULO123')).toEqual(['missing_lowercase'])
    expect(passwordIssues('SemNenhumDigito')).toEqual(['missing_digit'])
  })

  it('conta caracteres, não bytes, para o mínimo', () => {
    // 12 caracteres com acento (mais de 12 bytes) passam no mínimo.
    expect(passwordIssues('Ação-Pão-123')).toHaveLength(0)
    expect(Array.from('Ação-Pão-123')).toHaveLength(PASSWORD_MIN_LENGTH)
  })

  it('recusa senha acima de 72 bytes (limite do bcrypt)', () => {
    expect(passwordIssues(`Aa1${'x'.repeat(69)}`)).toEqual([])
    expect(passwordIssues(`Aa1${'x'.repeat(70)}`)).toEqual(['too_long'])
    // Caractere de 2 bytes conta em dobro.
    expect(passwordIssues(`Aa1${'ç'.repeat(35)}`)).toEqual(['too_long'])
  })

  it('aceita maiúsculas e minúsculas acentuadas', () => {
    expect(passwordIssues('ÉÇÃOáéíóú12345')).toEqual([])
  })
})

describe('passwordSchema', () => {
  it('devolve os mesmos códigos como mensagens do Zod', () => {
    const result = passwordSchema.safeParse('curta')
    expect(result.success).toBe(false)
    expect(result.error?.issues.map((i) => i.message)).toEqual([
      'too_short',
      'missing_uppercase',
      'missing_digit',
    ])
  })
})
