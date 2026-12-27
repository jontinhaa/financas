import { describe, expect, it } from 'vitest'

import { compareCashOffer } from './cashOffer.ts'
import type { Simulation } from './simulate.ts'
import {
  percentFromBp,
  renderCashOffer,
  renderSimulation,
  shortMonth,
  wishBoughtText,
  wishGaveUpText,
  wishListText,
  wishSavedText,
  type PlannerTextContext,
} from './texts.ts'

/** Formatação só para o teste, sem ponto flutuante. */
const money = (cents: number) => {
  const sign = cents < 0 ? '-' : ''
  const abs = Math.abs(cents)
  return `${sign}R$ ${String(Math.trunc(abs / 100))},${String(abs % 100).padStart(2, '0')}`
}
const ctx: PlannerTextContext = { today: '2026-12-15', money }

const tight: Simulation = {
  verdict: 'tight',
  reason: null,
  installmentCents: 24000,
  months: [
    { month: '2027-01', billCents: 115000, purchaseCents: 24000, slackCents: 31000, parts: null },
    { month: '2027-02', billCents: 115000, purchaseCents: 24000, slackCents: 31000, parts: null },
    { month: '2027-03', billCents: 115000, purchaseCents: 24000, slackCents: 31000, parts: null },
    { month: '2027-04', billCents: 90000, purchaseCents: 24000, slackCents: 56000, parts: null },
    { month: '2027-05', billCents: 90000, purchaseCents: 24000, slackCents: 56000, parts: null },
  ],
  minSlackCents: 31000,
  tightestMonth: '2027-01',
  averageIncomeCents: 500000,
  historyMonths: 3,
  averageMonths: [],
  availableLimitCents: null,
  endings: [
    {
      groupId: 'tv',
      cardId: 'inter',
      description: 'TV',
      monthlyCents: 25000,
      lastMonth: '2027-03',
    },
  ],
  wait: { months: 3, firstMonth: '2027-04', minSlackCents: 56000 },
}
const label = { item: 'celular', totalCents: 240000, installments: 10, cardName: 'Inter' }

const scolding = /culpa|vergonha|irrespons|absurd|descontrol|de novo|pare de|você precisa|impulso/i

function checkVoice(text: string) {
  expect(text.match(/\p{Extended_Pictographic}/gu)?.length ?? 0).toBeLessThanOrEqual(1)
  expect(text).toMatch(/\d/)
  expect(text).not.toMatch(scolding)
}

describe('renderSimulation', () => {
  it('veredito, faturas, a parcela que acaba e o "se esperar"', () => {
    const text = renderSimulation(tight, label, ctx)
    expect(text).toBe(
      [
        'Celular de R$ 2400,00 em 10x de R$ 240,00 no Inter: cabe, mas aperta.',
        'Faturas com a compra: jan/2027 R$ 1390,00 · fev/2027 R$ 1390,00 · mar/2027 R$ 1390,00 · abr/2027 R$ 1140,00 …',
        'O mês mais apertado é jan/2027, com R$ 310,00 de folga pela média.',
        'TV acaba em mar/2027 e libera R$ 250,00 por mês.',
        'Se esperar 3 meses, cabe com R$ 560,00 de folga no mês mais apertado. 🦥',
      ].join('\n'),
    )
    checkVoice(text)
  })

  it('sem emoji no Financin', () => {
    expect(renderSimulation(tight, label, { ...ctx, emoji: false })).not.toMatch(/🦥/)
  })

  it('limite estourado fala do limite livre', () => {
    const text = renderSimulation(
      { ...tight, verdict: 'no_fit', reason: 'limit', availableLimitCents: 180000, wait: null },
      label,
      ctx,
    )
    expect(text).toContain('o limite livre é R$ 1800,00')
    expect(text).toContain('Não cabe agora.')
    checkVoice(text)
  })

  it('no vermelho diz quanto falta e sugere a geladeira', () => {
    const text = renderSimulation(
      { ...tight, verdict: 'no_fit', reason: 'slack', minSlackCents: -21000, wait: null },
      label,
      ctx,
    )
    expect(text).toContain('Em jan/2027 faltariam R$ 210,00')
    expect(text).toContain('guardar na geladeira')
    checkVoice(text)
  })

  it('à vista na conta e sem receita', () => {
    const cash = renderSimulation(
      {
        ...tight,
        verdict: 'fits',
        months: [
          { month: '2026-12', billCents: 0, purchaseCents: 30000, slackCents: 124000, parts: null },
        ],
        minSlackCents: 124000,
        tightestMonth: '2026-12',
        endings: [],
        wait: null,
      },
      { item: 'fone', totalCents: 30000, installments: 1, cardName: null },
      ctx,
    )
    expect(cash).toBe(
      'Fone de R$ 300,00 à vista: cabe com folga.\nPela média, o mês fecha com uns R$ 1240,00 de folga depois da compra. 🦥',
    )
    const unknown = renderSimulation(
      {
        ...tight,
        verdict: 'limit_only',
        minSlackCents: null,
        tightestMonth: null,
        wait: null,
        historyMonths: 0,
      },
      label,
      ctx,
    )
    expect(unknown).toContain('olhei só o limite e as faturas')
    checkVoice(unknown)
  })
})

describe('renderCashOffer', () => {
  it('desconto, taxa e conselho', () => {
    const offer = { savingCents: 20000, savingBp: 833, monthlyRateBp: 160 }
    const input = { cashCents: 220000, installmentTotalCents: 240000, installments: 10 }
    const yes = renderCashOffer(offer, input, { ...tight, minSlackCents: 90000 }, ctx)
    expect(yes).toContain('à vista sai R$ 200,00 mais barato, 8,33% de desconto')
    expect(yes).toContain('1,6% ao mês')
    expect(yes).toContain('vai de à vista')
    checkVoice(yes)
    const no = renderCashOffer(offer, input, { ...tight, minSlackCents: -30000 }, ctx)
    expect(no).toContain('R$ 300,00 no vermelho')
    checkVoice(no)
    const none = renderCashOffer(
      { savingCents: 0, savingBp: 0, monthlyRateBp: 0 },
      input,
      null,
      ctx,
    )
    expect(none).toContain('Sem desconto à vista')
    checkVoice(none)
  })
})

describe('geladeira', () => {
  it('textos dos botões e da lista', () => {
    const texts = [
      wishSavedText('fone', 30000, '2026-12-22', ctx),
      wishGaveUpText(30000, 124000, ctx),
      wishListText([{ title: 'fone', amountCents: 30000, remindOn: '2026-12-22' }], 124000, ctx),
      wishListText([], 0, ctx),
    ]
    expect(texts[0]).toBe(
      'Guardei fone de R$ 300,00 na geladeira. Sem pressa: volto a perguntar no dia 22/12. 🦥',
    )
    expect(texts[2]).toBe(
      'Na geladeira (1 desejo, R$ 300,00):\n1. fone · R$ 300,00 · pergunto em 22/12\nEste ano você deixou de gastar R$ 1240,00.',
    )
    for (const text of texts) checkVoice(text)
    expect(wishBoughtText('fone', ctx)).toMatch(/^Fone comprado/)
  })

  it('meses e porcentagens curtos', () => {
    expect(shortMonth('2026-12', '2026-12-15')).toBe('dez')
    expect(shortMonth('2027-01', '2026-12-15')).toBe('jan/2027')
    expect(percentFromBp(800)).toBe('8%')
    expect(percentFromBp(833)).toBe('8,33%')
    expect(percentFromBp(160)).toBe('1,6%')
    expect(percentFromBp(105)).toBe('1,05%')
  })
})

describe('renderCashOffer: à vista mais caro', () => {
  it('diz que o à vista custa mais, com a diferença', () => {
    const input = { cashCents: 250000, installmentTotalCents: 240000, installments: 10 }
    const offer = compareCashOffer(input)
    expect(renderCashOffer(offer, input, null, ctx)).toBe(
      'À vista R$ 2500,00 sai R$ 100,00 mais caro que 10x de R$ 240,00 (R$ 2400,00 no total). Parcelado sem juros ganha. 🦥',
    )
  })
})
