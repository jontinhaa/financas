import { describe, expect, it } from 'vitest'

import { EMPTY_FILTER, isEmptyFilter, searchLedger, type LedgerFilter } from './search.ts'

const row = (id: string, over: object = {}) => ({
  id,
  accountId: 'banco',
  categoryId: 'mercado' as string | null,
  amountCents: -3250,
  occurredOn: '2026-12-10',
  description: 'Açaí da praça',
  bankDescription: null as string | null,
  tagIds: [] as string[],
  transferId: null as string | null,
  ...over,
})
const names = {
  account: (id: string) => ({ banco: 'Banco Inter', cartao: 'Cartão' })[id] ?? '',
  category: (id: string) => ({ mercado: 'Alimentação' })[id] ?? '',
  tag: (id: string) => ({ viagem: 'Viagem' })[id] ?? '',
}
const rows = [
  row('acai'),
  row('uber', {
    description: 'Uber',
    amountCents: -3200,
    accountId: 'cartao',
    categoryId: null,
    tagIds: ['viagem'],
    occurredOn: '2025-03-02',
  }),
  row('salario', { description: 'Salário', amountCents: 300000, categoryId: 'renda' }),
  row('ida', { description: 'Reserva', amountCents: -5000, categoryId: null, transferId: 't' }),
]
const find = (over: Partial<LedgerFilter>) =>
  searchLedger(rows, { ...EMPTY_FILTER, ...over }, names).map((r) => r.id)

describe('searchLedger', () => {
  it('acha sem acento, pela conta, categoria, tag e descrição do banco', () => {
    expect(find({ text: 'acai' })).toEqual(['acai'])
    expect(find({ text: 'cartao' })).toEqual(['uber'])
    expect(find({ text: 'ALIMENTACAO' })).toEqual(['acai'])
    expect(find({ text: 'viagem uber' })).toEqual(['uber'])
    expect(find({ text: 'viagem acai' })).toEqual([])
  })

  it('acha pelo valor: redondo pega os centavos, exato só ele', () => {
    expect(find({ text: '32' })).toEqual(['acai', 'uber'])
    expect(find({ text: 'R$ 32,50' })).toEqual(['acai'])
    expect(find({ text: '3.000,00' })).toEqual(['salario'])
  })

  it('separa gasto, receita e transferência', () => {
    expect(find({ kind: 'expense' })).toEqual(['acai', 'uber'])
    expect(find({ kind: 'income' })).toEqual(['salario'])
    expect(find({ kind: 'transfer' })).toEqual(['ida'])
  })

  it('combina filtros; "sem categoria" não traz transferência', () => {
    expect(find({ categoryIds: [null] })).toEqual(['uber'])
    expect(find({ accountIds: ['banco'], from: '2026-12-10', to: '2026-12-10' })).toEqual([
      'acai',
      'salario',
      'ida',
    ])
    expect(find({ tagIds: ['viagem'], from: '2026-01-01' })).toEqual([])
  })

  it('reconhece o filtro vazio', () => {
    expect(isEmptyFilter({ ...EMPTY_FILTER, text: '  ' })).toBe(true)
    expect(isEmptyFilter({ ...EMPTY_FILTER, kind: 'income' })).toBe(false)
  })
})
