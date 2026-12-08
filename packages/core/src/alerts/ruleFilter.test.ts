import { describe, expect, it } from 'vitest'

import { alertRuleFilterSchema } from './ruleFilter.ts'

describe('alertRuleFilterSchema', () => {
  it('aceita filtro vazio (regra sobre tudo)', () => {
    expect(alertRuleFilterSchema.parse({})).toEqual({})
  })

  it('aceita um filtro completo', () => {
    const filter = {
      categoryNames: ['Delivery'],
      accountKinds: ['credit_card'],
      minAmountCents: 1000,
      maxAmountCents: 50000,
      descriptionContains: 'ifood',
    }
    expect(alertRuleFilterSchema.parse(filter)).toEqual(filter)
  })

  it('recusa chave desconhecida em vez de ignorar', () => {
    expect(alertRuleFilterSchema.safeParse({ categoria: ['Mercado'] }).success).toBe(false)
  })

  it('recusa valor que não é centavos inteiros', () => {
    expect(alertRuleFilterSchema.safeParse({ minAmountCents: 10.5 }).success).toBe(false)
    expect(alertRuleFilterSchema.safeParse({ minAmountCents: -1 }).success).toBe(false)
  })

  it('recusa mínimo maior que o máximo', () => {
    expect(
      alertRuleFilterSchema.safeParse({ minAmountCents: 500, maxAmountCents: 100 }).success,
    ).toBe(false)
  })

  it('recusa tipo de conta inventado e listas grandes demais', () => {
    expect(alertRuleFilterSchema.safeParse({ accountKinds: ['poupanca'] }).success).toBe(false)
    expect(
      alertRuleFilterSchema.safeParse({
        categoryNames: Array.from({ length: 11 }, (_, i) => `c${i}`),
      }).success,
    ).toBe(false)
  })
})
