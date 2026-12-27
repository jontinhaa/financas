import { describe, expect, it } from 'vitest'

import type { DashboardRow } from '../dashboard/flows.ts'
import { categoryPath, resolveSubject, rowsMatchingText, type AnswerCategory } from './subject.ts'

const category = (id: string, name: string, parentId: string | null = null): AnswerCategory => ({
  id,
  name,
  kind: 'expense',
  parentId,
  archivedAt: null,
})

const categories: AnswerCategory[] = [
  category('alimentacao', 'Alimentação'),
  category('mercado', 'Mercado', 'alimentacao'),
  category('delivery', 'Delivery', 'alimentacao'),
  category('lazer', 'Lazer'),
  category('namorada', 'Namorada', 'lazer'),
  category('transporte', 'Transporte'),
  { ...category('velha', 'Academia'), archivedAt: '2026-01-01' },
  { ...category('salario', 'Salário'), kind: 'income' },
]

let seq = 0
const spent = (cents: number, description: string, extra: Partial<DashboardRow> = {}) => {
  seq += 1
  return {
    id: `t${String(seq)}`,
    accountId: 'inter',
    categoryId: null,
    amountCents: -cents,
    occurredOn: '2026-12-05',
    transferId: null,
    description,
    ...extra,
  } satisfies DashboardRow
}

const sources = {
  categories,
  tags: [{ id: 'viagem', name: 'Viagem' }],
  accounts: [
    { id: 'inter', name: 'Inter' },
    { id: 'nubank', name: 'Nubank' },
  ],
  transactions: [
    spent(800, 'Pix enviado Bia Souza Lima'),
    spent(3000, 'Compra no débito', { bankDescription: 'PADARIA SOL NASCENTE' }),
    { ...spent(5000, 'Pix recebido Bia Souza'), amountCents: 5000 },
    spent(2000, 'Transferência Bia', { transferId: 'x' }),
  ],
}

describe('resolveSubject', () => {
  it('nome igual, sem acento, no plural, sem artigo nem possessivo', () => {
    expect(resolveSubject('alimentacao', sources)).toEqual({
      kind: 'match',
      subject: { kind: 'category', id: 'alimentacao' },
    })
    expect(resolveSubject('MERCADOS', sources)).toMatchObject({
      subject: { kind: 'category', id: 'mercado' },
    })
    expect(resolveSubject('a minha namorada', sources)).toMatchObject({
      subject: { kind: 'category', id: 'namorada' },
    })
  })

  it('tag e conta pelo nome', () => {
    expect(resolveSubject('viagens', sources)).toMatchObject({
      subject: { kind: 'tag', id: 'viagem' },
    })
    expect(resolveSubject('nubank', sources)).toMatchObject({
      subject: { kind: 'account', id: 'nubank' },
    })
  })

  it('sinônimo comum e erro de digitação pequeno', () => {
    expect(resolveSubject('uber', sources)).toMatchObject({
      subject: { kind: 'category', id: 'transporte' },
    })
    expect(resolveSubject('mercdo', sources)).toMatchObject({
      subject: { kind: 'category', id: 'mercado' },
    })
    // "comida" encaixa em mais de uma: a pessoa escolhe.
    expect(resolveSubject('comida', sources)).toEqual({
      kind: 'candidates',
      subjects: [
        { kind: 'category', id: 'alimentacao' },
        { kind: 'category', id: 'mercado' },
        { kind: 'category', id: 'delivery' },
      ],
    })
  })

  it('texto na descrição ou na descrição do extrato, só em gastos', () => {
    expect(resolveSubject('bia souza', sources)).toEqual({
      kind: 'match',
      subject: { kind: 'text', text: 'bia souza' },
    })
    expect(resolveSubject('padaria sol', sources)).toMatchObject({
      subject: { kind: 'text', text: 'padaria sol' },
    })
  })

  it('arquivada responde pelo nome igual, porque ainda tem história', () => {
    expect(resolveSubject('academia', sources)).toMatchObject({ subject: { id: 'velha' } })
  })

  it('de receita, curto demais e nada parecido: não acha', () => {
    expect(resolveSubject('salario', sources)).toEqual({ kind: 'none' })
    expect(resolveSubject('a', sources)).toEqual({ kind: 'none' })
    expect(resolveSubject('farmacia', sources)).toEqual({ kind: 'none' })
  })
})

describe('rowsMatchingText', () => {
  it('cada palavra no começo de uma palavra; sem transferência nem entrada', () => {
    expect(rowsMatchingText(sources.transactions, 'bia').map((r) => r.description)).toEqual([
      'Pix enviado Bia Souza Lima',
    ])
    expect(rowsMatchingText(sources.transactions, 'ouza')).toEqual([])
    expect(rowsMatchingText(sources.transactions, 'a')).toEqual([])
  })
})

describe('categoryPath', () => {
  it('mãe › filha, ou só o nome', () => {
    expect(categoryPath('namorada', categories)).toBe('Lazer › Namorada')
    expect(categoryPath('lazer', categories)).toBe('Lazer')
    expect(categoryPath('sumiu', categories)).toBe('categoria apagada')
  })
})

describe('resolveSubject com palavras a mais', () => {
  it('sem nada pelo nome inteiro, tenta o começo dele', () => {
    expect(resolveSubject('bia souza semana passada', sources)).toEqual({
      kind: 'match',
      subject: { kind: 'text', text: 'bia souza' },
    })
  })
})
