import { describe, expect, it } from 'vitest'

import { parseEntryPhrase, type PhraseContext, type PhraseResult } from './entryPhrase.ts'
import { isLikelyHallucination, normalizeSpokenEntry } from './spoken.ts'

const ctx: PhraseContext = {
  today: '2026-12-08',
  accounts: [{ id: 'inter', name: 'Inter' }],
  categories: [],
  rules: [],
  fallbackAccountId: 'inter',
}

function spoken(text: string): PhraseResult {
  return parseEntryPhrase(normalizeSpokenEntry(text), ctx)
}

function entry(result: PhraseResult) {
  if (!result.ok) throw new Error(`esperava sucesso, veio ${result.reason}`)
  return result.entry
}

describe('normalizeSpokenEntry', () => {
  it.each([
    ['quarenta reais no açaí', '40 reais no açaí'],
    ['cem reais', '100 reais'],
    ['cento e vinte reais farmácia', '120 reais farmácia'],
    ['mil e quinhentos do freela', '1500 do freela'],
    ['dois mil e quinhentos aluguel', '2500 aluguel'],
    ['um real de bala', '1 real de bala'],
    ['quarenta e dois e cinquenta almoço', '42 e 50 almoço'],
    ['40 reais e 50 centavos no mercado', '40,50 reais no mercado'],
    ['quarenta reais e cinquenta centavos de pão', '40,50 reais de pão'],
    ['tênis em três vezes de cem', 'tênis 3x de 100'],
    ['tênis em 3 vezes de 100', 'tênis 3x de 100'],
    ['uber 23,90 dia cinco', 'uber 23,90 dia 5'],
  ])('"%s" → "%s"', (input, output) => {
    expect(normalizeSpokenEntry(input)).toBe(output)
  })

  it('com algarismo na frase, não converte nome próprio', () => {
    expect(normalizeSpokenEntry('Bar Dois Irmãos, 30 reais')).toBe('Bar Dois Irmãos, 30 reais')
  })

  it('"um" e "uma" só viram número antes de real ou mil', () => {
    expect(normalizeSpokenEntry('um café cinco reais')).toBe('um café 5 reais')
    expect(normalizeSpokenEntry('uma pizza de cinquenta')).toBe('uma pizza de 50')
  })

  it('mantém a pontuação colada no número convertido', () => {
    expect(normalizeSpokenEntry('açaí, quarenta.')).toBe('açaí, 40.')
  })
})

describe('frase falada até o parser', () => {
  it.each([
    ['Gastei R$ 40,00 no açaí, no débito.', -4000, 'Açaí'],
    ['gastei 40 reais no açaí', -4000, 'Açaí'],
    ['quarenta reais no açaí', -4000, 'Açaí'],
    ['40 reais e 50 centavos no mercado', -4050, 'Mercado'],
    ['quarenta reais e cinquenta centavos de pão', -4050, 'Pão'],
    ['2 mil reais aluguel', -200000, 'Aluguel'],
    ['cento e vinte reais farmácia', -12000, 'Farmácia'],
    ['cem reais farmácia', -10000, 'Farmácia'],
    ['Bar Dois Irmãos, 30 reais', -3000, 'Bar Dois Irmãos'],
    ['um café, 5 reais', -500, 'Um café'],
    ['paguei cinquenta conto na farmácia', -5000, 'Farmácia'],
    ['almoço às 12h30, 32 reais', -3200, 'Almoço às 12h30'],
  ])('"%s"', (text, cents, description) => {
    expect(entry(spoken(text))).toMatchObject({ amountCents: cents, description })
  })

  it('receita falada', () => {
    expect(entry(spoken('recebi mil e quinhentos do freela'))).toMatchObject({
      kind: 'income',
      amountCents: 150000,
      description: 'Freela',
    })
  })

  it('dois valores falados continuam ambíguos (nunca adivinha 42,50)', () => {
    expect(spoken('quarenta e dois e cinquenta almoço')).toEqual({
      ok: false,
      reason: 'ambiguous_amount',
    })
  })

  it('parcelas faladas ficam para o app', () => {
    expect(spoken('tênis em três vezes de cem')).toMatchObject({
      ok: false,
      reason: 'installments',
      partial: { cents: 30000, installments: 3, description: 'Tênis' },
    })
  })

  it('"dia cinco" vira data', () => {
    expect(entry(spoken('uber 23,90 dia cinco')).occurredOn).toBe('2026-12-05')
  })
})

describe('isLikelyHallucination', () => {
  it.each([
    '',
    '   ',
    'Obrigado.',
    'Obrigado por assistir.',
    'Legendas pela comunidade Amara.org',
    'Tchau',
    '...',
  ])('"%s" é ruído', (text) => {
    expect(isLikelyHallucination(text)).toBe(true)
  })

  it.each(['açaí 40', 'quarenta reais no açaí', 'quanto gastei com mercado?', 'almoço trinta'])(
    '"%s" é fala de verdade',
    (text) => {
      expect(isLikelyHallucination(text)).toBe(false)
    },
  )
})
