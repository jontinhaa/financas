import { describe, expect, it } from 'vitest'

import { storeErrorFor } from './supabaseStore.ts'

describe('erros do banco', () => {
  it('traduz os códigos do PostgREST e do Postgres', () => {
    expect(storeErrorFor({ message: 'falhou' }).code).toBe('network')
    expect(storeErrorFor({ code: '', message: '' }).code).toBe('network')
    expect(storeErrorFor({ code: 'PGRST301', message: '' }).code).toBe('signed_out')
    expect(storeErrorFor({ code: '42501', message: '' }).code).toBe('not_allowed')
    expect(storeErrorFor({ code: '23503', message: '' }).code).toBe('invalid')
    expect(storeErrorFor({ code: '54000', message: '' }).code).toBe('rate_limited')
    expect(storeErrorFor({ code: 'XX000', message: '' }).code).toBe('unknown')
  })
})
