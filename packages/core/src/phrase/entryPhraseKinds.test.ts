import { describe, expect, it } from 'vitest'

import { parseEntryPhrase, type PhraseContext } from './entryPhrase.ts'

const ctx: PhraseContext = {
  today: '2026-12-24',
  accounts: [
    { id: 'inter', name: 'Inter', kind: 'checking' },
    { id: 'cartao', name: 'Cartão Inter', kind: 'credit_card' },
    { id: 'itau', name: 'Itaú', kind: 'checking' },
    { id: 'poupanca', name: 'Poupança', kind: 'savings' },
    { id: 'bolso', name: 'Bolso', kind: 'cash' },
  ],
  categories: [
    { id: 'freela', name: 'Freela', kind: 'income', archivedAt: null },
    { id: 'mercado', name: 'Mercado', kind: 'expense', archivedAt: null },
  ],
  rules: [],
  fallbackAccountId: 'itau',
}

const read = (text: string, more: Partial<PhraseContext> = {}) =>
  parseEntryPhrase(text, { ...ctx, ...more })

describe('receita sem "recebi"', () => {
  it.each([
    ['ganhei 100 do pai', 10000, 'Pai'],
    ['salário 2000', 200000, 'Salário'],
    ['estorno 30 loja', 3000, 'Estorno loja'],
    ['freela 800', 80000, 'Freela'],
    ['caiu 50 de cashback', 5000, 'Cashback'],
  ])('"%s"', (text, amountCents, description) => {
    expect(read(text)).toMatchObject({
      ok: true,
      entry: { kind: 'income', amountCents, description },
    })
  })

  it('o verbo de gasto manda', () => {
    expect(read('paguei o salário da Ana 200')).toMatchObject({
      ok: true,
      entry: { kind: 'expense', amountCents: -20000, description: 'Salário da Ana' },
    })
  })
})

describe('crédito, débito e dinheiro escolhem a conta', () => {
  it.each([
    ['almoço 32 crédito inter', 'cartao', 'Almoço'],
    ['almoço 32 no débito inter', 'inter', 'Almoço'],
    ['almoço 32 inter', 'inter', 'Almoço'],
    ['almoço 32 no crédito', 'cartao', 'Almoço'],
    ['almoço 32 dinheiro', 'bolso', 'Almoço'],
    ['crédito celular 20', 'itau', 'Crédito celular'],
  ])('"%s"', (text, accountId, description) => {
    expect(read(text)).toMatchObject({ ok: true, entry: { accountId, description } })
  })

  it('duas contas correntes e "no débito" não adivinham', () => {
    expect(read('almoço 32 no débito', { fallbackAccountId: null })).toMatchObject({
      ok: false,
      reason: 'needs_account',
      partial: { cents: 3200, description: 'Almoço', accountId: null },
    })
  })
})

describe('dinheiro entre contas não vira gasto', () => {
  it.each([
    ['transferi 200 pro itaú', null, 'itau'],
    ['transferi 200 do inter pro itaú', 'inter', 'itau'],
    ['transferi 200 pro itaú do inter', 'inter', 'itau'],
    ['transferi 200 do inter', 'inter', null],
    ['transferência 200 inter itaú', 'inter', 'itau'],
    ['guardei 100 na poupança', null, 'poupanca'],
    ['mandei 50 pra conta inter', null, 'inter'],
  ])('"%s"', (text, accountId, toAccountId) => {
    expect(read(text)).toMatchObject({
      ok: false,
      reason: 'transfer',
      partial: { kind: 'transfer', accountId, toAccountId },
    })
  })

  it.each([
    ['transferi 200 pra bia', 'Transferi pra bia'],
    ['mandei 50 pra bia', 'Bia'],
    ['mandei 50 do inter pra bia', 'Bia'],
    ['pix de 50 pra bia', 'Pix pra bia'],
  ])('para outra pessoa é gasto: "%s"', (text, description) => {
    expect(read(text)).toMatchObject({ ok: true, entry: { kind: 'expense', description } })
  })
})

describe('fatura paga', () => {
  it.each([
    ['paguei a fatura 500 inter', null, 'cartao'],
    ['paguei a fatura 500', null, 'cartao'],
    ['fatura do cartão inter 500 pelo itaú', 'itau', 'cartao'],
    ['paguei o cartão inter 500', null, 'cartao'],
  ])('"%s"', (text, accountId, toAccountId) => {
    expect(read(text)).toMatchObject({
      ok: false,
      reason: 'card_payment',
      partial: { kind: 'transfer', cents: 50000, accountId, toAccountId },
    })
  })

  it('fatura de outra coisa é gasto', () => {
    expect(read('fatura da vivo 80')).toMatchObject({
      ok: true,
      entry: { kind: 'expense', amountCents: -8000, description: 'Fatura da vivo' },
    })
  })

  it('comprar no cartão não é pagar o cartão', () => {
    expect(read('paguei 50 no cartão inter padaria')).toMatchObject({
      ok: true,
      entry: { accountId: 'cartao', description: 'Padaria' },
    })
  })
})

describe('data à frente e parcelas devolvem o que foi lido', () => {
  it.each([
    ['gasolina 50 amanhã', '2026-12-25'],
    ['gasolina 50 depois de amanhã', '2026-12-26'],
  ])('"%s"', (text, occurredOn) => {
    expect(read(text)).toMatchObject({
      ok: false,
      reason: 'future_date',
      partial: { cents: 5000, description: 'Gasolina', occurredOn },
    })
  })

  it.each([
    ['tênis 300 em 3x crédito inter', 30000],
    ['tênis 3x de 100 crédito inter', 30000],
    ['tênis 300 em 3 vezes crédito inter', 30000],
  ])('"%s"', (text, cents) => {
    expect(read(text)).toMatchObject({
      ok: false,
      reason: 'installments',
      partial: { cents, installments: 3, description: 'Tênis', accountId: 'cartao' },
    })
  })

  it('1x é à vista', () => {
    expect(read('tênis 300 em 1x inter')).toMatchObject({
      ok: true,
      entry: { amountCents: -30000, description: 'Tênis' },
    })
  })
})

describe('o que os outros fazem com a pessoa é dinheiro que entra', () => {
  it.each([
    ['bia me devolveu 40', 4000, 'Bia'],
    ['me pagaram 300 pelo site', 30000, 'Site'],
    ['a loja devolveu 40', 4000, 'Loja'],
    ['meu pai me deu 100', 10000, 'Meu pai'],
  ])('"%s"', (text, amountCents, description) => {
    expect(read(text)).toMatchObject({
      ok: true,
      entry: { kind: 'income', amountCents, description },
    })
  })

  it.each(['devolvi 40 pra bia', 'me cobraram 40 de taxa', 'paguei 40 pra bia'])(
    '"%s" continua gasto',
    (text) => {
      expect(read(text)).toMatchObject({ ok: true, entry: { kind: 'expense', amountCents: -4000 } })
    },
  )
})

describe('"cartão" diz de onde sai', () => {
  it('um cartão só: é nele; cartão de débito é a conta', () => {
    expect(read('almoço 32 no cartão')).toMatchObject({
      ok: true,
      entry: { accountId: 'cartao', description: 'Almoço' },
    })
    expect(read('almoço 32 no cartão de débito inter')).toMatchObject({
      ok: true,
      entry: { accountId: 'inter' },
    })
  })

  it('mais de um cartão: pergunta, em vez de cair no banco', () => {
    const accounts = [
      ...ctx.accounts,
      { id: 'roxo', name: 'Roxinho', kind: 'credit_card' as const },
    ]
    expect(read('almoço 32 no cartão', { accounts })).toMatchObject({
      ok: false,
      reason: 'ambiguous_account',
    })
    expect(read('almoço 32 no roxinho', { accounts })).toMatchObject({
      ok: true,
      entry: { accountId: 'roxo' },
    })
  })
})

describe('pix para conta própria', () => {
  it.each(['pix de 200 pra minha poupança', 'pix 200 para a poupança'])('"%s"', (text) => {
    expect(read(text)).toMatchObject({
      ok: false,
      reason: 'transfer',
      partial: { cents: 20000, toAccountId: 'poupanca' },
    })
  })

  it('a única poupança vale mesmo com outro nome', () => {
    const accounts = ctx.accounts.map((a) => (a.id === 'poupanca' ? { ...a, name: 'Reserva' } : a))
    expect(read('guardei 100 na poupança', { accounts })).toMatchObject({
      ok: false,
      reason: 'transfer',
      partial: { toAccountId: 'poupanca' },
    })
  })

  it.each(['pix 50 inter', 'pix de 50 pra bia'])('"%s" continua gasto', (text) => {
    expect(read(text)).toMatchObject({ ok: true, entry: { kind: 'expense', amountCents: -5000 } })
  })
})
