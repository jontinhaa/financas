import { describe, expect, it } from 'vitest'

import type { CategoryRule } from '../import/rules.ts'
import {
  parseEntryPhrase,
  PHRASE_MAX_LENGTH,
  resolveEntryParts,
  type EntryParts,
  type PhraseCategory,
  type PhraseContext,
  type PhraseResult,
} from './entryPhrase.ts'

const accounts = [
  { id: 'inter', name: 'Inter' },
  { id: 'cartao-inter', name: 'Cartão Inter' },
  { id: 'itau', name: 'Itaú' },
  { id: 'nubank', name: 'Nubank Roxinho' },
  { id: 'mp', name: 'Mercado Pago' },
]

const categories: PhraseCategory[] = [
  { id: 'mercado', name: 'Mercado', kind: 'expense', archivedAt: null },
  { id: 'alimentacao', name: 'Alimentação', kind: 'expense', archivedAt: null },
  { id: 'transporte', name: 'Transporte', kind: 'expense', archivedAt: null },
  { id: 'freela', name: 'Freela', kind: 'income', archivedAt: null },
  { id: 'lazer-velho', name: 'Lazer', kind: 'expense', archivedAt: '2026-01-01T00:00:00Z' },
]

const rules: CategoryRule[] = [
  { pattern: 'almoco', categoryId: 'alimentacao', hits: 3, updatedAt: '2026-11-01T00:00:00Z' },
  { pattern: 'uber', categoryId: 'transporte', hits: 1, updatedAt: '2026-11-01T00:00:00Z' },
]

const ctx: PhraseContext = {
  today: '2026-12-08',
  accounts,
  categories,
  rules,
  fallbackAccountId: null,
}

function entry(result: PhraseResult) {
  if (!result.ok) throw new Error(`esperava sucesso, veio ${result.reason}`)
  return result.entry
}

function reason(result: PhraseResult) {
  if (result.ok) throw new Error('esperava falha')
  return result.reason
}

describe('parseEntryPhrase', () => {
  it('entende o caso clássico: descrição, valor e conta', () => {
    expect(entry(parseEntryPhrase('almoço 32 inter', ctx))).toEqual({
      kind: 'expense',
      amountCents: -3200,
      occurredOn: '2026-12-08',
      description: 'Almoço',
      accountId: 'inter',
      accountFromPhrase: true,
      categoryId: 'alimentacao',
    })
  })

  it.each([
    ['almoço 32,50 inter', -3250],
    ['almoço 32.5 inter', -3250],
    ['almoço R$ 32,50 inter', -3250],
    ['almoço r$32 inter', -3200],
    ['almoço 1.234,56 inter', -123456],
    ['almoço 32 reais inter', -3200],
    ['almoço -32 inter', -3200],
  ])('lê o valor de "%s"', (text, cents) => {
    const parsed = entry(parseEntryPhrase(text, ctx))
    expect(parsed.amountCents).toBe(cents)
    expect(parsed.description).toBe('Almoço')
  })

  it('a conta pode vir em qualquer lugar, com acento ou sem', () => {
    expect(entry(parseEntryPhrase('itau mercado 120', ctx)).accountId).toBe('itau')
    expect(entry(parseEntryPhrase('mercado 120 ITAÚ', ctx)).accountId).toBe('itau')
  })

  it('prefere o nome inteiro da conta: "cartão inter" não é a conta Inter', () => {
    const parsed = entry(parseEntryPhrase('uber 18 cartão inter', ctx))
    expect(parsed.accountId).toBe('cartao-inter')
    expect(parsed.description).toBe('Uber')
    expect(parsed.categoryId).toBe('transporte')
  })

  it('acha a conta por uma palavra que só ela tem', () => {
    expect(entry(parseEntryPhrase('farmácia 45 nubank', ctx)).accountId).toBe('nubank')
  })

  it('palavra que é nome de categoria não escolhe conta sozinha', () => {
    const parsed = entry(parseEntryPhrase('mercado 50 inter', ctx))
    expect(parsed.accountId).toBe('inter')
    expect(parsed.description).toBe('Mercado')
    expect(parsed.categoryId).toBe('mercado')
  })

  it('sem conta na frase, usa a de reserva; sem reserva, pede a conta', () => {
    const withFallback = { ...ctx, fallbackAccountId: 'itau' }
    const parsed = entry(parseEntryPhrase('padaria 12', withFallback))
    expect(parsed.accountId).toBe('itau')
    expect(parsed.accountFromPhrase).toBe(false)
    expect(reason(parseEntryPhrase('padaria 12', ctx))).toBe('needs_account')
  })

  it('reserva que não está mais entre as contas ativas não vale', () => {
    const stale = { ...ctx, fallbackAccountId: 'conta-arquivada' }
    expect(reason(parseEntryPhrase('padaria 12', stale))).toBe('needs_account')
  })

  it('palavra de duas contas ao mesmo tempo é ambígua', () => {
    const twins = { ...ctx, accounts: [...accounts, { id: 'nubank-pj', name: 'Nubank PJ' }] }
    expect(reason(parseEntryPhrase('café 8 nubank', twins))).toBe('ambiguous_account')
  })

  it('duas contas diferentes na mesma frase são ambíguas', () => {
    expect(reason(parseEntryPhrase('almoço 32 inter nubank', ctx))).toBe('ambiguous_account')
    expect(reason(parseEntryPhrase('almoço 32 cartão inter itaú', ctx))).toBe('ambiguous_account')
    // "Cartão Inter" inteiro é uma conta só, não "Inter" mais outra.
    expect(entry(parseEntryPhrase('tênis 450 cartão inter', ctx)).accountId).toBe('cartao-inter')
  })

  it.each([
    ['hoje', '2026-12-08'],
    ['ontem', '2026-12-07'],
    ['anteontem', '2026-12-06'],
    ['dia 5', '2026-12-05'],
    ['dia 20', '2026-11-20'],
    ['05/12', '2026-12-05'],
    ['5/11/2026', '2026-11-05'],
    ['30/11/26', '2026-11-30'],
  ])('lê a data "%s"', (date, expected) => {
    const parsed = entry(parseEntryPhrase(`almoço 32 inter ${date}`, ctx))
    expect(parsed.occurredOn).toBe(expected)
    expect(parsed.amountCents).toBe(-3200)
    expect(parsed.description).toBe('Almoço')
  })

  it('"dia 31" num mês que não tem 31 dias é data inválida', () => {
    const march = { ...ctx, today: '2026-03-10' }
    expect(reason(parseEntryPhrase('almoço 32 inter dia 31', march))).toBe('invalid_date')
    expect(reason(parseEntryPhrase('almoço 32 inter 31/02', ctx))).toBe('invalid_date')
  })

  it('não aceita data no futuro', () => {
    expect(reason(parseEntryPhrase('almoço 32 inter 25/12/2026', ctx))).toBe('future_date')
  })

  it('dd/mm sem ano é a mais recente: na virada do ano, o dezembro que passou', () => {
    const january = { ...ctx, today: '2027-01-02' }
    expect(entry(parseEntryPhrase('almoço 32 inter 20/12', january)).occurredOn).toBe('2026-12-20')
    expect(entry(parseEntryPhrase('almoço 32 inter 25/12', ctx)).occurredOn).toBe('2025-12-25')
    expect(entry(parseEntryPhrase('almoço 32 inter 02/01', january)).occurredOn).toBe('2027-01-02')
  })

  it('"recebi" e "+" viram receita, com a categoria de receita', () => {
    const freela = entry(parseEntryPhrase('recebi 800 freela itau', ctx))
    expect(freela.kind).toBe('income')
    expect(freela.amountCents).toBe(80000)
    expect(freela.description).toBe('Freela')
    expect(freela.categoryId).toBe('freela')
    expect(entry(parseEntryPhrase('pix da Bia +40 inter', ctx)).amountCents).toBe(4000)
  })

  it('categoria pelo nome só vale para o mesmo tipo e para categoria ativa', () => {
    expect(entry(parseEntryPhrase('recebi 30 mercado inter', ctx)).categoryId).toBeNull()
    expect(entry(parseEntryPhrase('lazer 30 inter', ctx)).categoryId).toBeNull()
  })

  it('sem regra nem nome de categoria, a categoria fica vazia', () => {
    expect(entry(parseEntryPhrase('presente da tia 90 inter', ctx)).categoryId).toBeNull()
  })

  it('tira palavras de ligação das pontas e mantém o que a pessoa escreveu', () => {
    expect(entry(parseEntryPhrase('pão de queijo 9 no inter', ctx)).description).toBe(
      'Pão de queijo',
    )
  })

  it.each([
    ['', 'empty'],
    ['   ', 'empty'],
    ['almoço inter', 'no_amount'],
    ['2 pães 10 inter', 'ambiguous_amount'],
    ['tv 3000 em 10x inter', 'installments'],
    ['32 inter', 'no_description'],
    ['x'.repeat(PHRASE_MAX_LENGTH + 1), 'too_long'],
  ])('recusa "%s" com %s', (text, expected) => {
    expect(reason(parseEntryPhrase(text, ctx))).toBe(expected)
  })

  it('valor zero não é valor', () => {
    expect(reason(parseEntryPhrase('almoço 0 inter', ctx))).toBe('no_amount')
  })

  it('a conta "Mercado Pago" só entra pelo nome inteiro', () => {
    const parsed = entry(parseEntryPhrase('ifood 40 mercado pago', ctx))
    expect(parsed.accountId).toBe('mp')
    expect(parsed.description).toBe('Ifood')
  })
})

describe('resolveEntryParts (a frase lida pela IA)', () => {
  const parts = (over: Partial<EntryParts> = {}): EntryParts => ({
    kind: 'expense',
    amountText: '32',
    description: 'almoço',
    accountHint: 'inter',
    dateHint: null,
    ...over,
  })

  it('usa as mesmas regras do parser: valor, conta, data e categoria', () => {
    expect(entry(resolveEntryParts(parts({ dateHint: 'ontem' }), ctx))).toEqual({
      kind: 'expense',
      amountCents: -3200,
      occurredOn: '2026-12-07',
      description: 'Almoço',
      accountId: 'inter',
      accountFromPhrase: true,
      categoryId: 'alimentacao',
    })
  })

  it('receita fica positiva; valor com milhar e centavos', () => {
    const result = entry(
      resolveEntryParts(
        parts({ kind: 'income', amountText: '1.200,50', description: 'freela' }),
        ctx,
      ),
    )
    expect(result).toMatchObject({ kind: 'income', amountCents: 120050, categoryId: 'freela' })
  })

  it('aceita "R$ 32" e datas "dia 5" e "05/12"', () => {
    expect(entry(resolveEntryParts(parts({ amountText: 'R$ 32' }), ctx)).amountCents).toBe(-3200)
    expect(entry(resolveEntryParts(parts({ dateHint: 'dia 5' }), ctx)).occurredOn).toBe(
      '2026-12-05',
    )
    expect(entry(resolveEntryParts(parts({ dateHint: '05/12' }), ctx)).occurredOn).toBe(
      '2026-12-05',
    )
  })

  it('sem conta citada, vale a de reserva; sem reserva, pede a conta', () => {
    const noHint = parts({ accountHint: null })
    expect(reason(resolveEntryParts(noHint, ctx))).toBe('needs_account')
    const result = entry(resolveEntryParts(noHint, { ...ctx, fallbackAccountId: 'itau' }))
    expect(result).toMatchObject({ accountId: 'itau', accountFromPhrase: false })
  })

  it('conta citada que não existe cai na reserva, sem fingir que achou', () => {
    const result = entry(
      resolveEntryParts(parts({ accountHint: 'bradesco' }), { ...ctx, fallbackAccountId: 'itau' }),
    )
    expect(result).toMatchObject({ accountId: 'itau', accountFromPhrase: false })
  })

  it('conta ambígua continua ambígua', () => {
    expect(reason(resolveEntryParts(parts({ accountHint: 'inter nubank' }), ctx))).toBe(
      'ambiguous_account',
    )
  })

  it('recusa valor inválido, zero ou grande demais, sem confiar na IA', () => {
    for (const amountText of ['', 'trinta', '0', '32,123', '9999999999999']) {
      expect(reason(resolveEntryParts(parts({ amountText }), ctx))).toBe('no_amount')
    }
  })

  it('recusa data que não entende, data futura e descrição vazia', () => {
    expect(reason(resolveEntryParts(parts({ dateHint: 'semana que vem' }), ctx))).toBe(
      'invalid_date',
    )
    expect(reason(resolveEntryParts(parts({ dateHint: '09/12/2026' }), ctx))).toBe('future_date')
    expect(reason(resolveEntryParts(parts({ description: '   ' }), ctx))).toBe('no_description')
    expect(reason(resolveEntryParts(parts({ description: 'x'.repeat(201) }), ctx))).toBe('too_long')
  })
})

describe('parseEntryPhrase — "mil" e frase falada (fatia 13)', () => {
  it.each([
    ['aluguel 2 mil reais inter', -200000],
    ['notebook 1,5 mil inter', -150000],
    ['carro 12 mil inter', -1200000],
  ])('"mil" depois do valor multiplica em inteiro: "%s"', (text, cents) => {
    const parsed = entry(parseEntryPhrase(text, ctx))
    expect(parsed.amountCents).toBe(cents)
    expect(parsed.description).not.toMatch(/mil/i)
  })

  it('"mil" que passa do teto não vira valor', () => {
    expect(reason(parseEntryPhrase('casa 99999999 mil inter', ctx))).toBe('no_amount')
  })

  it('tira o verbo de abertura e o meio de pagamento solto no fim', () => {
    const parsed = entry(
      parseEntryPhrase('Gastei R$ 40,00 no açaí, no débito.', {
        ...ctx,
        fallbackAccountId: 'inter',
      }),
    )
    expect(parsed).toMatchObject({ amountCents: -4000, description: 'Açaí' })
    expect(entry(parseEntryPhrase('paguei 50 conto na farmácia inter', ctx)).description).toBe(
      'Farmácia',
    )
    expect(entry(parseEntryPhrase('comprei pão 8 inter no pix', ctx)).description).toBe('Pão')
  })

  it('meio de pagamento no começo continua na descrição', () => {
    expect(entry(parseEntryPhrase('pix da Bia +40 inter', ctx)).description).toBe('Pix da Bia')
  })

  it('meio de pagamento que é a descrição inteira fica', () => {
    expect(entry(parseEntryPhrase('pix 50 inter', ctx)).description).toBe('Pix')
    expect(entry(parseEntryPhrase('dinheiro 20 inter', ctx)).description).toBe('Dinheiro')
    expect(entry(parseEntryPhrase('açaí 40 inter no cartão de crédito', ctx)).description).toBe(
      'Açaí',
    )
  })

  it('verbo sozinho não vira descrição', () => {
    expect(reason(parseEntryPhrase('gastei 40 inter', ctx))).toBe('no_description')
  })

  it('valor com ponto decimal e valor em formato estrangeiro', () => {
    expect(entry(parseEntryPhrase('R$40.00 uber inter', ctx)).amountCents).toBe(-4000)
    expect(reason(parseEntryPhrase('R$ 1,234.56 uber inter', ctx))).toBe('no_amount')
  })
})
