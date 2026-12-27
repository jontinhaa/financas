import { describe, expect, it } from 'vitest'

import { guessCategory, knownPlace } from './guess.ts'

const categories = [
  { id: 'mercado', kind: 'expense' as const, archivedAt: null },
  { id: 'lanche', kind: 'expense' as const, archivedAt: null },
  { id: 'velha', kind: 'expense' as const, archivedAt: '2026-01-01' },
  { id: 'renda', kind: 'income' as const, archivedAt: null },
]
const row = (categoryId: string, occurredOn: string, description = 'Padaria Sol') => ({
  categoryId,
  occurredOn,
  description,
  amountCents: -100,
  transferId: null,
})
const rules = [
  { id: 'r', pattern: 'padaria', categoryId: 'mercado', hits: 1, updatedAt: '2026-01-01' },
]

describe('guessCategory', () => {
  it('repete a última escolha no mesmo lugar, antes da regra', () => {
    const rows = [row('mercado', '2026-11-01'), row('lanche', '2026-12-01')]
    expect(guessCategory('padaria sol', 'expense', { rows, rules, categories })).toBe('lanche')
  })

  it('lugar novo cai na regra; sem regra, não chuta', () => {
    const input = { rows: [], rules, categories }
    expect(guessCategory('Padaria da Vila', 'expense', input)).toBe('mercado')
    expect(guessCategory('Oficina', 'expense', input)).toBeNull()
  })

  it('reconhece o lugar pelo começo do nome, sem acento', () => {
    const rows = [row('lanche', '2026-12-01', 'Tacacá da Esquina')]
    expect(guessCategory('tacaca', 'expense', { rows, rules: [], categories })).toBe('lanche')
    expect(guessCategory('taca', 'expense', { rows, rules: [], categories })).toBeNull()
  })

  it('começo de nome que serve para duas categorias não vira chute', () => {
    const rows = [
      row('lanche', '2026-12-01', 'Mercado Livre'),
      row('mercado', '2026-11-01', 'Mercado Sol'),
    ]
    expect(guessCategory('mercado', 'expense', { rows, rules: [], categories })).toBeNull()
  })

  it('não sugere categoria arquivada nem do outro tipo', () => {
    const rows = [row('velha', '2026-12-01')]
    expect(guessCategory('Padaria Sol', 'income', { rows, rules, categories })).toBeNull()
    expect(guessCategory('Padaria Sol', 'expense', { rows, rules: [], categories })).toBeNull()
  })
})

describe('knownPlace', () => {
  const row = (description: string, occurredOn: string, accountId: string, more = {}) => ({
    description,
    occurredOn,
    accountId,
    amountCents: -2500,
    categoryId: null,
    transferId: null,
    ...more,
  })
  const rows = [
    row('Tacacá da Esquina', '2026-12-01', 'banco'),
    row('Tacacá da Esquina', '2026-12-10', 'cartao'),
    row('Mercado Azul', '2026-12-02', 'banco'),
    row('Mercado Verde', '2026-12-03', 'cartao'),
    row('Pedro', '2026-12-04', 'banco', { amountCents: 5000 }),
  ]

  it('acha o último do mesmo lugar, mesmo com o nome pela metade', () => {
    expect(knownPlace('tacaca', 'expense', rows)?.accountId).toBe('cartao')
    expect(knownPlace('TACACA DA ESQUINA', 'expense', rows)?.accountId).toBe('cartao')
  })

  it('começo que serve a dois lugares, sentido trocado ou desconhecido: não chuta', () => {
    expect(knownPlace('mercado', 'expense', rows)).toBeNull()
    expect(knownPlace('pedro', 'expense', rows)).toBeNull()
    expect(knownPlace('pedro', 'income', rows)?.accountId).toBe('banco')
    expect(knownPlace('farmacia', 'expense', rows)).toBeNull()
    expect(knownPlace('', 'expense', rows)).toBeNull()
  })
})
