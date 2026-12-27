import { describe, expect, it } from 'vitest'

import { followUpOfEdit } from './reviewOnEdit.ts'
import type { Transaction, TransactionInput } from './types.ts'

const imported: Transaction = {
  id: 't1',
  accountId: 'a1',
  categoryId: null,
  amountCents: -8990,
  occurredOn: '2026-11-20',
  description: 'Compra no debito - Mercado Bom Preço',
  source: 'import',
  status: 'pending_review',
  createdAt: '2026-11-21T00:00:00Z',
  importId: 'i1',
  bankDescription: 'Compra no debito - Mercado Bom Preço',
  tagIds: [],
  transferId: null,
  installment: null,
}

const edit = (categoryId: string | null, description = 'Mercado do mês'): TransactionInput => ({
  accountId: 'a1',
  categoryId,
  amountCents: -8990,
  occurredOn: '2026-11-20',
  description,
})

describe('followUpOfEdit', () => {
  it('pendente: salvar confirma e aprende pela descrição original do banco', () => {
    expect(followUpOfEdit(imported, edit('mercado'))).toEqual({
      kind: 'confirm',
      confirmation: { id: 't1', categoryId: 'mercado', pattern: 'mercado bom preco' },
    })
  })

  it('pendente sem categoria: confirma sem regra', () => {
    expect(followUpOfEdit(imported, edit(null))).toEqual({
      kind: 'confirm',
      confirmation: { id: 't1', categoryId: null, pattern: null },
    })
  })

  it('já revisado com categoria trocada: aprende a correção', () => {
    const reviewed = { ...imported, status: 'confirmed' as const, categoryId: 'padaria' }
    expect(followUpOfEdit(reviewed, edit('mercado'))).toEqual({
      kind: 'learn',
      lesson: { pattern: 'mercado bom preco', categoryId: 'mercado' },
    })
  })

  it('já revisado sem trocar a categoria, ou tirando a categoria: nada', () => {
    const reviewed = { ...imported, status: 'confirmed' as const, categoryId: 'mercado' }
    expect(followUpOfEdit(reviewed, edit('mercado'))).toEqual({ kind: 'none' })
    expect(followUpOfEdit(reviewed, edit(null))).toEqual({ kind: 'none' })
  })

  it('lançamento manual não ensina nada', () => {
    const manual = { ...imported, source: 'manual' as const, status: 'confirmed' as const }
    expect(followUpOfEdit(manual, edit('mercado'))).toEqual({ kind: 'none' })
  })

  it('descrição já reescrita antes: a regra ainda sai do texto do banco', () => {
    const renamed = {
      ...imported,
      status: 'confirmed' as const,
      categoryId: 'padaria',
      description: 'Mercado do mês',
    }
    expect(followUpOfEdit(renamed, edit('mercado'))).toEqual({
      kind: 'learn',
      lesson: { pattern: 'mercado bom preco', categoryId: 'mercado' },
    })
  })

  it('descrição sem nome de lugar não vira regra', () => {
    const pix = {
      ...imported,
      status: 'confirmed' as const,
      description: 'PIX ENVIADO 123',
      bankDescription: 'PIX ENVIADO 123',
    }
    expect(followUpOfEdit(pix, edit('mercado'))).toEqual({ kind: 'none' })
  })
})
