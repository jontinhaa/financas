/** Frases inventadas, no jeito dos bancos. Nenhuma veio de aviso de verdade. */
import { describe, expect, it } from 'vitest'

import { parseBankNotice, twinNotices, waitingNotices } from './parseNotice.ts'

describe('parseBankNotice', () => {
  it.each([
    [
      'Compra no crédito aprovada',
      'Compra de R$ 25,90 APROVADA em PADARIA DO PORTO para o cartão com final 1234.',
      { kind: 'expense', cents: 2590, who: 'PADARIA DO PORTO', credit: true },
    ],
    [
      'Banco Norte',
      'Compra aprovada no cartão final 1234, R$ 1.235,00 em 24/12 às 12:30 em LOJA SOL.',
      { kind: 'expense', cents: 123500, who: 'LOJA SOL', credit: true },
    ],
    [
      'Compra no débito',
      'Você fez uma compra de R$ 8,00 em Banca Central, com o cartão de débito.',
      { kind: 'expense', cents: 800, who: 'Banca Central', credit: false },
    ],
    [
      'Pix enviado',
      'Você enviou um Pix de R$ 10 para Maria Exemplo.',
      { kind: 'expense', cents: 1000, who: 'Maria Exemplo', credit: false, pix: true },
    ],
    [
      'Pix recebido',
      'Você recebeu um Pix de R$ 50,00 de João Exemplo',
      { kind: 'income', cents: 5000, who: 'João Exemplo', credit: false, pix: true },
    ],
    [
      'Pagamento realizado',
      'Pagamento de R$ 99,90 para Internet Rápida realizado com sucesso',
      { kind: 'expense', cents: 9990, who: 'Internet Rápida', credit: false },
    ],
    [
      'Tacacá da Praça',
      'R$ 25,00 com Visa •••• 1234',
      { kind: 'expense', cents: 2500, who: 'Tacacá da Praça', credit: true },
    ],
    [
      'Compra aprovada',
      'Valor: R$\u00a012,00.',
      { kind: 'expense', cents: 1200, who: '', credit: false },
    ],
  ])('%s: %s', (title, text, expected) => {
    expect(parseBankNotice(title, text)).toEqual(expected)
  })

  it.each([
    ['Compra negada', 'Sua compra de R$ 25,00 em LOJA foi negada.'],
    ['Compra não aprovada', 'A compra de R$ 25,00 não foi autorizada.'],
    ['Estorno', 'Estorno de R$ 25,00 da compra em LOJA.'],
    ['Limite', 'Você tem R$ 5.000,00 de limite para compra.'],
    ['Oferta', 'Compra acima de R$ 100,00 ganha cashback!'],
    ['Fatura', 'Sua fatura de R$ 900,00 fecha amanhã. Pagamento até dia 10.'],
    ['Pix agendado', 'Pix de R$ 40,00 para Maria agendado.'],
    ['Cobrança', 'João pediu R$ 30,00 por Pix. Faça o pagamento.'],
    ['Pix', 'Maria recebeu seu Pix de R$ 10,00.'],
    ['Oi', 'Seu saldo é R$ 100,00.'],
    ['Compra aprovada', 'Sem valor na frase.'],
  ])('não lança: %s', (title, text) => {
    expect(parseBankNotice(title, text)).toBeNull()
  })
})

describe('compra que passou, com outra frase no fim', () => {
  it.each([
    ['Compra de R$ 32,00 em PADARIA SOL. Limite disponível: R$ 1.200,00', 3200, 'PADARIA SOL'],
    ['Compra de R$ 32,00 aprovada em PADARIA SOL, limite disponível R$ 90,00', 3200, 'PADARIA SOL'],
    ['Compra de R$ 40,00 aprovada em MERCADO. Você ganhou R$ 1,00 de cashback', 4000, 'MERCADO'],
    ['Compra de R$ 40,00 aprovada em MERCADO. Entra na fatura de janeiro.', 4000, 'MERCADO'],
    ['Compra de R$ 18,00 aprovada em LOJA DO DESCONTO', 1800, 'LOJA DO DESCONTO'],
    ['Compra de R$ 18,00 em BAR. Não reconhece? Bloqueie o cartão.', 1800, 'BAR'],
  ])('%s', (text, cents, who) => {
    expect(parseBankNotice('Compra aprovada', text)).toMatchObject({ kind: 'expense', cents, who })
  })

  it.each([
    'Compra de R$ 89,90 reprovada em LOJA X',
    'Compra de R$ 89,90 em LOJA X bloqueada por segurança',
    'Compra de R$ 89,90 em LOJA X não autorizada: limite insuficiente',
    'Compra de R$ 89,90 em LOJA X. Não foi aprovada por falta de saldo.',
    'Pagamento de R$ 500,00 da fatura de dezembro',
    'Pagamento de R$ 500,00 para a sua fatura',
    'Pix de R$ 50,00 para Bia Souza agendado',
    'R$ 30,00 de desconto na sua próxima compra em LOJA X',
  ])('continua fora: %s', (text) => {
    expect(parseBankNotice('Aviso', text)).toBeNull()
  })
})

describe('o nome da loja e os conselhos não contam como notícia (falha V7)', () => {
  it.each([
    ['Compra de R$ 80,00 aprovada em SUSPENSAO CAR', 'SUSPENSAO CAR'],
    ['Compra de R$ 80,00 em TV PROGRAMADORA aprovada', 'TV PROGRAMADORA'],
    [
      'Compra de R$ 80,00 aprovada em POSTO. Se não foi você, a compra pode ser cancelada.',
      'POSTO',
    ],
  ])('%s', (text, who) => {
    expect(parseBankNotice('Compra aprovada', text)).toMatchObject({ cents: 8000, who })
  })
  it('na carteira, o título é a loja', () => {
    expect(parseBankNotice('Suspensao Car', 'R$ 80,00 com Visa •••• 1234')?.cents).toBe(8000)
    expect(parseBankNotice('Recusada', 'R$ 80,00 com Visa •••• 1234')).toBeNull()
    expect(parseBankNotice('Transação recusada', 'R$ 80,00 com Visa •••• 1234')).toBeNull()
  })
  it.each([
    'Compra de R$ 40,00 em PADARIA SOL foi desfeita',
    'Compra de R$ 40,00 em PADARIA SOL negada',
    'Compra de R$ 40,00 em Padaria Sol. A transação foi negada.',
    'COMPRA DE R$ 40,00 EM PADARIA SOL NEGADA',
    'Compra de R$ 40,00 em PADARIA SOL cancelada pelo app',
  ])('não passou: %s', (text) => {
    expect(parseBankNotice('Aviso', text)).toBeNull()
  })
})

describe('compra parcelada', () => {
  it.each([
    ['Compra de R$ 300,00 em 3x aprovada em LOJA FORTE no cartão final 1234', 30000, 3],
    ['Compra de R$ 300,00 em LOJA FORTE em 3 vezes no cartão', 30000, 3],
    ['Compra em 3x de R$ 100,00 em LOJA FORTE no cartão', 30000, 3],
    ['Compra parcelada 3x R$ 100,00 em LOJA FORTE no cartão', 30000, 3],
    ['Compra em 3x no valor de R$ 300,00 em LOJA FORTE no cartão', 30000, 3],
  ])('%s', (text, cents, installments) => {
    expect(parseBankNotice('Compra aprovada', text)).toMatchObject({
      cents,
      installments,
      who: 'LOJA FORTE',
      credit: true,
    })
  })

  it('oferta de parcelar no fim não vira parcela', () => {
    const notice = parseBankNotice(
      'Compra aprovada',
      'Compra de R$ 300,00 em LOJA FORTE no cartão. Divida em 3x sem juros no app',
    )
    expect(notice).toMatchObject({ cents: 30000 })
    expect(notice).not.toHaveProperty('installments')
  })
})

describe('waitingNotices', () => {
  const entry = { amountCents: -2590, occurredOn: '2026-12-24' }
  const notice = { kind: 'expense', cents: 2590, on: '2026-12-25' } as const

  it('mesmo valor e sentido, até dois dias, já está lançado', () => {
    expect(waitingNotices([notice], [entry])).toEqual([])
    for (const other of [
      { ...notice, on: '2026-12-27' },
      { ...notice, kind: 'income' as const },
      { ...notice, cents: 2591 },
    ])
      expect(waitingNotices([other], [entry])).toEqual([other])
  })

  it('cada lançamento dá baixa em um aviso só', () => {
    expect(waitingNotices([notice, { ...notice }], [entry])).toHaveLength(1)
    // O primeiro já foi lançado daqui: o lançamento é dele, e o segundo continua à espera.
    expect(waitingNotices([notice], [entry], [notice])).toEqual([notice])
    expect(waitingNotices([notice], [entry, entry], [notice])).toEqual([])
  })

  it('parcelado bate com a primeira parcela', () => {
    const split = { kind: 'expense', cents: 10_000, on: '2026-12-24', installments: 3 } as const
    expect(waitingNotices([split], [{ ...entry, amountCents: -3334 }])).toEqual([])
    expect(waitingNotices([split], [{ ...entry, amountCents: -3400 }])).toEqual([split])
  })
})

describe('recusa colada no nome da loja (falha W4)', () => {
  it.each([
    ['Banco', 'Compra de R$ 50,00 em PADARIA SOL NEGADA'],
    ['Banco', 'Compra de R$ 50,00 em Padaria Sol Negada'],
    ['Banco', 'Compra de R$ 50,00 em PADARIA SOL - NEGADA'],
    ['Banco', 'Compra no valor de R$ 50,00 em PADARIA SOL Não Autorizada'],
    ['Banco', 'Pix de R$ 50,00 para Bia Souza Não Realizado'],
    ['Banco', 'Atenção! Se foi você, tente de novo: compra de R$ 50,00 em PADARIA SOL negada'],
    ['Compra não aprovada', 'Compra de R$ 50,00 em PADARIA SOL'],
    // Sem dizer que passou, o nome que parece recusa fica de fora.
    ['Banco', 'Compra de R$ 50,00 em SUSPENSAO CAR'],
  ])('não vira gasto: %s, %s', (title, text) => {
    expect(parseBankNotice(title, text)).toBeNull()
  })

  it.each([
    ['Compra aprovada', 'Compra de R$ 50,00 em SUSPENSAO CAR', 'SUSPENSAO CAR'],
    ['Banco', 'Você pagou R$ 50,00 em TV PROGRAMADORA', 'TV PROGRAMADORA'],
    ['Banco', 'Compra de R$ 50,00 em PADARIA SOL', 'PADARIA SOL'],
    [
      'Banco',
      'Compra de R$ 50,00 em PADARIA SOL. Se não reconhece, ela pode ser cancelada.',
      'PADARIA SOL',
    ],
  ])('continua gasto: %s, %s', (title, text, who) => {
    expect(parseBankNotice(title, text)).toMatchObject({ kind: 'expense', cents: 5000, who })
  })
})

describe('twinNotices (falha Y1)', () => {
  const at = (id: string, wallet: boolean, on = '2026-12-24', cents = 4731) => ({
    id,
    wallet,
    on,
    cents,
    kind: 'expense' as const,
  })
  const pairs = (...list: Parameters<typeof twinNotices>[0]) => [...twinNotices(list)]

  it('banco e carteira, mesmo valor, até um dia: é par', () => {
    expect(pairs(at('b', false), at('c', true))).toEqual([
      ['c', 'b'],
      ['b', 'c'],
    ])
    expect(pairs(at('b', false), at('c', true, '2026-12-25'))).toHaveLength(2)
    expect(pairs(at('b', false), at('c', true, '2026-12-26'))).toEqual([])
    expect(pairs(at('b', false), at('c', true, '2026-12-24', 4732))).toEqual([])
  })

  it('dois avisos do mesmo lado são duas compras, e entrada não entra', () => {
    expect(pairs(at('b', false), at('b2', false))).toEqual([])
    expect(pairs(at('c', true), at('c2', true))).toEqual([])
    expect(pairs({ ...at('b', false), kind: 'income' }, at('c', true))).toEqual([])
  })

  it('a passagem de todo dia faz par no próprio dia, um para um', () => {
    const twins = twinNotices([
      at('b1', false, '2026-12-23'),
      at('b2', false, '2026-12-24'),
      at('c2', true, '2026-12-24'),
      at('c1', true, '2026-12-23'),
      at('c3', true, '2026-12-24'),
    ])
    expect(twins.get('c1')).toBe('b1')
    expect(twins.get('c2')).toBe('b2')
    expect(twins.has('c3')).toBe(false)
  })

  it('a pessoa já disse que são duas: não pergunta de novo', () => {
    expect(pairs(at('b', false), { ...at('c', true), apart: true })).toEqual([])
  })
})
