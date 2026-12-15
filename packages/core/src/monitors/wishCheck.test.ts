import { describe, expect, it } from 'vitest'

import { runMonitors } from './runMonitors.ts'
import { id, input, rule } from './testing.ts'

const wishRule = rule('wish_check', { localTime: '19:00' })
const wish = (name: string, remindOn: string, amountCents = 30000) => ({
  id: id(name),
  amountCents,
  remindOn,
})

describe('wish_check (Preguiça)', () => {
  it('pergunta no dia marcado, só depois da hora da regra', () => {
    const wishes = [wish('fone', '2026-12-10')]
    expect(
      runMonitors(input({ rules: [wishRule], wishes, now: { date: '2026-12-10', time: '18:59' } })),
    ).toEqual([])
    const drafts = runMonitors(
      input({ rules: [wishRule], wishes, now: { date: '2026-12-10', time: '19:00' } }),
    )
    expect(drafts).toEqual([
      {
        ruleId: wishRule.id,
        monitorKey: 'wish_check',
        dedupeKey: `wish:${id('fone')}:2026-12-10`,
        payload: {
          type: 'wish_check',
          wishId: id('fone'),
          amountCents: 30000,
          remindOn: '2026-12-10',
        },
      },
    ])
  })

  it('rodada perdida ainda pergunta nos dias seguintes, com a mesma chave', () => {
    const drafts = runMonitors(
      input({
        rules: [wishRule],
        wishes: [wish('fone', '2026-12-08')],
        now: { date: '2026-12-10', time: '08:00' },
      }),
    )
    expect(drafts.map((d) => d.dedupeKey)).toEqual([`wish:${id('fone')}:2026-12-08`])
  })

  it('não pergunta antes do dia nem depois de 30 dias', () => {
    const wishes = [
      wish('cedo', '2026-12-11'),
      wish('velho', '2026-11-09'),
      wish('limite', '2026-11-10'),
    ]
    const drafts = runMonitors(
      input({ rules: [wishRule], wishes, now: { date: '2026-12-10', time: '20:00' } }),
    )
    expect(drafts.map((d) => d.dedupeKey)).toEqual([`wish:${id('limite')}:2026-11-10`])
  })

  it('vigia desligado (sem a regra) não fala; retrato antigo sem desejos também não', () => {
    expect(runMonitors(input({ rules: [], wishes: [wish('fone', '2026-12-01')] }))).toEqual([])
    expect(runMonitors(input({ rules: [wishRule] }))).toEqual([])
  })
})
