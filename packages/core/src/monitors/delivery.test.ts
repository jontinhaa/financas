import { describe, expect, it } from 'vitest'

import { renderAlert, type RenderContext } from './catalog.ts'
import { isQuietTime, renderTelegramDigest, TELEGRAM_TEXT_LIMIT } from './delivery.ts'
import type { AlertPayload } from './payload.ts'
import { id } from './testing.ts'

const money = (cents: number) =>
  `R$ ${String(Math.trunc(cents / 100))},${String(Math.abs(cents) % 100).padStart(2, '0')}`

const ctx: RenderContext = {
  money,
  categoryName: () => 'Mercado',
  accountName: () => 'Inter',
  transactionLabel: () => 'Netflix',
}

const duplicate: AlertPayload = {
  type: 'duplicate_charge',
  accountId: id('conta'),
  amountCents: 5590,
  transactions: [
    { id: id('a'), occurredOn: '2026-12-03' },
    { id: id('b'), occurredOn: '2026-12-04' },
  ],
}
const unusual: AlertPayload = {
  type: 'unusual_spend',
  transactionId: id('a'),
  categoryId: id('mercado'),
  occurredOn: '2026-12-08',
  amountCents: 48000,
  typicalCents: 12000,
}
const budget: AlertPayload = {
  type: 'budget_threshold',
  categoryId: id('mercado'),
  month: '2026-12',
  level: 80,
  plannedCents: 30000,
  spentCents: 24000,
}

const EMOJI = /\p{Extended_Pictographic}/gu
const emojis = (text: string) => text.match(EMOJI)?.length ?? 0

describe('horário de silêncio', () => {
  it.each([
    ['23:30', true],
    ['22:00', true],
    ['03:00', true],
    ['06:59', true],
    ['07:00', false],
    ['12:00', false],
    ['21:59', false],
  ])('22:00 às 07:00, às %s: silêncio = %s', (clock, quiet) => {
    expect(isQuietTime(clock, '22:00', '07:00')).toBe(quiet)
  })

  it('no mesmo dia (13:00 às 14:00) e com segundos vindos do banco', () => {
    expect(isQuietTime('13:30', '13:00:00', '14:00:00')).toBe(true)
    expect(isQuietTime('14:00', '13:00', '14:00')).toBe(false)
  })

  it('início igual ao fim desliga o silêncio', () => {
    expect(isQuietTime('03:00', '00:00', '00:00')).toBe(false)
  })

  it('hora fora do formato é recusada', () => {
    expect(() => isQuietTime('25:00', '22:00', '07:00')).toThrow(RangeError)
  })
})

describe('mensagem do Telegram', () => {
  it('sem aviso, nada a mandar', () => {
    expect(renderTelegramDigest([], ctx)).toBe('')
  })

  it('um aviso vai como no app, com o nome e o emoji do personagem', () => {
    const text = renderTelegramDigest([{ payload: duplicate }], ctx)
    const rendered = renderAlert(duplicate, ctx)
    expect(text).toBe(`Coruja: ${rendered.title}\n${rendered.body}`)
    expect(emojis(text)).toBe(1)
  })

  it('vários avisos viram um resumo só, sem nenhum emoji', () => {
    const text = renderTelegramDigest(
      [{ payload: duplicate }, { payload: unusual }, { payload: budget }],
      ctx,
    )
    expect(text.startsWith('3 avisos dos vigias:\n\nCoruja: Cobrança repetida?\n')).toBe(true)
    expect(text).toContain('\n\nOnça: Gasto fora do normal em Mercado\n')
    expect(text).toContain('\n\nJabuti: Mercado chegou a 80% do teto\n')
    expect(text.endsWith('Tudo também está em Avisos, no app.')).toBe(true)
    expect(emojis(text)).toBe(0)
  })

  it('sem emoji, o texto do aviso é o mesmo, só sem o emoji no fim', () => {
    const withEmoji = renderAlert(unusual, ctx)
    const without = renderAlert(unusual, ctx, { emoji: false })
    expect(`${without.body} ${withEmoji.persona.emoji}`).toBe(withEmoji.body)
  })

  it('nunca passa do limite do Telegram: o que não cabe vira "…e mais N"', () => {
    const many = Array.from({ length: 60 }, () => ({ payload: unusual }))
    const text = renderTelegramDigest(many, ctx)
    expect(text.length).toBeLessThanOrEqual(TELEGRAM_TEXT_LIMIT)
    expect(text).toMatch(/…e mais \d+ avisos: confere em Avisos, no app\.$/)

    const small = renderTelegramDigest(many.slice(0, 3), ctx, 400)
    expect(small.length).toBeLessThanOrEqual(400)
    expect(small).toMatch(/…e mais \d+ avisos?: confere em Avisos, no app\.$/)
  })
})
