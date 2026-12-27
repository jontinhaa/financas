import { describe, expect, it } from 'vitest'

import { CATALOG } from '../insights/catalog.ts'
import {
  AI_TASK_DEFINITIONS,
  aiEntrySchema,
  aiLensSchema,
  entryPartsFromAi,
  LENS_PROMPT,
  lensAiTask,
  lensAnswerSchema,
} from './aiTasks.ts'
import { REDACTED, redactForAi } from './redact.ts'

describe('AI_TASK_DEFINITIONS', () => {
  it('o JSON Schema cabe no modo strict e tem os mesmos campos do Zod', () => {
    for (const task of Object.values(AI_TASK_DEFINITIONS)) {
      const schema = task.jsonSchema as {
        additionalProperties: boolean
        required: string[]
        properties: Record<string, unknown>
      }
      expect(schema.additionalProperties).toBe(false)
      expect([...schema.required].sort()).toEqual(Object.keys(schema.properties).sort())
      const zodShape = (task.schema as unknown as { shape: Record<string, unknown> }).shape
      expect(Object.keys(zodShape).sort()).toEqual(Object.keys(schema.properties).sort())
    }
  })

  it('o prompt é fixo: sem chaves de template nem dados de ninguém', () => {
    for (const task of Object.values(AI_TASK_DEFINITIONS)) {
      expect(task.system).not.toMatch(/\$\{|\{\{/)
      expect(task.system).not.toMatch(/R\$\s?\d/)
    }
  })
})

describe('entryPartsFromAi', () => {
  const ai = {
    understood: true,
    kind: 'expense' as const,
    amountText: '32',
    description: 'Almoço',
    accountHint: null,
    dateHint: 'ontem',
  }

  it('devolve as partes; "não entendi" e campos vazios viram null', () => {
    expect(entryPartsFromAi(ai)).toEqual({
      kind: 'expense',
      amountText: '32',
      description: 'Almoço',
      accountHint: null,
      dateHint: 'ontem',
    })
    expect(entryPartsFromAi({ ...ai, understood: false })).toBeNull()
    expect(entryPartsFromAi({ ...ai, amountText: '' })).toBeNull()
  })

  it('o Zod barra campo a mais e tipo inventado', () => {
    expect(aiEntrySchema.safeParse(ai).success).toBe(true)
    expect(aiEntrySchema.safeParse({ ...ai, accountId: 'x' }).success).toBe(false)
    expect(aiEntrySchema.safeParse({ ...ai, kind: 'transfer' }).success).toBe(false)
  })

  it('descrição longa é cortada na última palavra inteira, sem recusar a resposta', () => {
    const long = `Almoço ${'demorado '.repeat(12)}no centro`
    const parsed = aiEntrySchema.parse({ ...ai, description: long })
    const parts = entryPartsFromAi(parsed)
    expect(parts?.description.length).toBeLessThanOrEqual(80)
    expect(parts?.description).toMatch(/^Almoço (demorado )*demorado$/)
    expect(aiEntrySchema.safeParse({ ...ai, description: 'x'.repeat(301) }).success).toBe(false)
  })
})

describe('redactForAi', () => {
  it('esconde e-mail, CPF, CNPJ, telefone, cartão e números longos', () => {
    expect(redactForAi('pix 50 pra fulano@mail.com')).toBe(`pix 50 pra ${REDACTED}`)
    expect(redactForAi('pix 50 cpf 123.456.789-09')).toBe(`pix 50 cpf ${REDACTED}`)
    expect(redactForAi('boleto 12.345.678/0001-90 200')).toBe(`boleto ${REDACTED} 200`)
    expect(redactForAi('pix 30 (91) 98765-4321')).toBe(`pix 30 ${REDACTED}`)
    expect(redactForAi('compra 1234 5678 9012 3456 de 20')).toBe(`compra ${REDACTED} de 20`)
    expect(redactForAi('conta 12345678 10')).toBe(`conta ${REDACTED} 10`)
  })

  it('pega também os formatos com espaço e os números colados em letras', () => {
    expect(redactForAi('pix 30 +55 (91) 98765 4321')).toBe(`pix 30 ${REDACTED}`)
    expect(redactForAi('pix 30 91 98888 7777')).toBe(`pix 30 ${REDACTED}`)
    expect(redactForAi('pix 30 98888-7777')).toBe(`pix 30 ${REDACTED}`)
    expect(redactForAi('pix 50 cpf 123 456 789 09')).toBe(`pix 50 cpf ${REDACTED}`)
    expect(redactForAi('boleto 12 345 678 0001 90 200')).toBe(`boleto ${REDACTED} 200`)
    expect(redactForAi('pix12345678901 de 20')).toBe(`pix${REDACTED} de 20`)
    expect(redactForAi('pix 40 chave 123e4567-e89b-12d3-a456-426614174000')).toBe(
      `pix 40 chave ${REDACTED}`,
    )
  })

  it('mantém valores e datas, que a IA precisa ler', () => {
    const text = 'aluguel 1.234.567,89 dia 05/12/2026 e 32,50'
    expect(redactForAi(text)).toBe(text)
    for (const kept of ['mercado 1200 dia 5', 'ipva 2025-2026 de 1.800,00', 'luz 123.456.789,00']) {
      expect(redactForAi(kept)).toBe(kept)
    }
    expect(redactForAi('almoço trinta e dois no inter ontem')).toBe(
      'almoço trinta e dois no inter ontem',
    )
  })
})

describe('lensAiTask', () => {
  const candidates = CATALOG.filter((e) =>
    ['calendario-de-calor', 'recordes', 'horario-do-dia', 'fatura'].includes(e.id),
  )
  const task = lensAiTask(candidates)
  const schema = task.jsonSchema as {
    additionalProperties: boolean
    required: string[]
    properties: Record<
      string,
      { enum?: unknown[]; items?: { enum?: unknown[] }; maxItems?: number }
    >
  }

  it('o JSON Schema strict e o Zod têm os mesmos campos', () => {
    expect(schema.additionalProperties).toBe(false)
    expect([...schema.required].sort()).toEqual(Object.keys(schema.properties).sort())
    expect(Object.keys(aiLensSchema.shape).sort()).toEqual(Object.keys(schema.properties).sort())
    expect(Object.keys(lensAnswerSchema.shape).sort()).toEqual(
      Object.keys(schema.properties).sort(),
    )
  })

  it('fecha os ids nas candidatas daquela pergunta', () => {
    const ids = candidates.map((e) => e.id)
    expect(schema.properties.match?.enum).toEqual([...ids, null])
    expect(schema.properties.excluded?.enum).toEqual([...ids, null])
    expect(schema.properties.alternatives?.items?.enum).toEqual(ids)
    expect(schema.properties.alternatives?.maxItems).toBe(3)
  })

  it('o prompt é o fixo mais o texto do catálogo, e nada da pessoa', () => {
    expect(task.system.startsWith(LENS_PROMPT)).toBe(true)
    expect(LENS_PROMPT).not.toMatch(/\$\{|\{\{/)
    const block = task.system.slice(LENS_PROMPT.length)
    expect(block).toContain('CANDIDATAS:')
    expect(block).toContain('- id: calendario-de-calor')
    expect(block).toContain('fora_do_app_porque: a fatura do Inter não traz a hora da compra')
    expect(block).not.toMatch(/R\$\s?\d/)
  })

  it('o Zod barra campo a mais, cobertura inventada e período fora da lista', () => {
    const ok = {
      match: 'fatura',
      coverage: 'exact',
      alternatives: [],
      excluded: null,
      period: null,
    }
    expect(aiLensSchema.safeParse(ok).success).toBe(true)
    expect(aiLensSchema.safeParse({ ...ok, texto: 'oi' }).success).toBe(false)
    expect(aiLensSchema.safeParse({ ...ok, coverage: 'talvez' }).success).toBe(false)
    expect(aiLensSchema.safeParse({ ...ok, period: 'today' }).success).toBe(false)
    expect(lensAnswerSchema.safeParse({ ...ok, alternatives: ['a', 'b', 'c', 'd'] }).success).toBe(
      false,
    )
  })
})
