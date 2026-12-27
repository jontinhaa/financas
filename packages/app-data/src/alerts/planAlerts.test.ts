import type { UpcomingItem } from '@financas/core'
import { describe, expect, it } from 'vitest'

import { ALERTS_OFF, planAlerts, type AlertSettings } from './planAlerts.ts'

const today = '2026-12-25' // sexta-feira
const now = new Date('2026-12-25T11:00:00Z') // 8h em Belém
const item = (over: Partial<UpcomingItem>): UpcomingItem => ({
  key: 'conta:1:2026-12-28',
  source: 'bill',
  on: '2026-12-28',
  label: 'Internet',
  amountCents: -9990,
  estimated: false,
  ...over,
})
const plan = (settings: Partial<AlertSettings>, items: UpcomingItem[] = [], at = now) =>
  planAlerts({ settings: { ...ALERTS_OFF, ...settings }, items, now: at, today })

describe('planAlerts', () => {
  it('desligado não agenda nada', () => {
    expect(plan({}, [item({})])).toEqual([])
  })

  it('avisa antes, no dia e no dia seguinte, sem valor no texto', () => {
    const alerts = plan({ bills: true }, [item({})])
    expect(alerts.map((a) => [a.id, a.title, a.at.toISOString()])).toEqual([
      ['vence:2026-12-28:antes', 'Internet vence amanhã', '2026-12-27T12:00:00.000Z'],
      ['vence:2026-12-28:dia', 'Internet vence hoje', '2026-12-28T12:00:00.000Z'],
      ['vence:2026-12-28:depois', 'Internet venceu ontem', '2026-12-29T12:00:00.000Z'],
    ])
    expect(JSON.stringify(alerts)).not.toContain('R$')
  })

  it('junta o mesmo dia num aviso só, e mostra o total se a pessoa quis', () => {
    const [first] = plan({ bills: true, daysBefore: 3, hour: 10, amounts: true }, [
      item({ on: '2026-12-29' }),
      item({ on: '2026-12-29', label: 'Cartão Norte', source: 'statement', estimated: true }),
      item({ on: '2026-12-29', label: 'Luz' }),
    ])
    expect(first).toMatchObject({
      title: '3 contas vencem em 3 dias',
      at: new Date('2026-12-26T13:00:00Z'),
      body: expect.stringMatching(
        /^Internet, Cartão Norte e Luz\. São cerca de R\$\s299,70\.$/,
      ) as string,
    })
  })

  it('o que se repete sem cadastro e o que já está marcado não tocam o celular', () => {
    expect(
      plan({ bills: true }, [item({ source: 'series' }), item({ source: 'scheduled' })]),
    ).toEqual([])
  })

  it('conta que venceu ontem ainda avisa hoje; mais antiga não insiste', () => {
    const late = (since: string) =>
      plan({ bills: true }, [item({ on: today, lateSince: since })]).map((a) => a.title)
    expect(late('2026-12-24')).toEqual(['Internet venceu ontem'])
    expect(late('2026-12-20')).toEqual([])
  })

  it('refazer o plano depois da hora não repete o aviso de hoje', () => {
    const due = [item({ on: today })]
    expect(plan({ bills: true }, due).map((a) => a.id)).toContain('vence:2026-12-25:dia')
    const later = plan({ bills: true }, due, new Date('2026-12-25T12:00:01Z'))
    expect(later.map((a) => a.id)).not.toContain('vence:2026-12-25:dia')
  })

  it('semana na segunda, mês no dia 1º, lembrete toda noite', () => {
    expect(plan({ week: true }).map((a) => a.id)).toEqual([
      'semana:2026-12-28',
      'semana:2027-01-04',
      'semana:2027-01-11',
      'semana:2027-01-18',
      'semana:2027-01-25',
    ])
    expect(plan({ close: true })).toMatchObject([
      { id: 'fechou:2027-01-01', title: 'Dezembro acabou', route: '/fechamento' },
    ])
    const nights = plan({ daily: true })
    expect(nights).toHaveLength(32)
    expect(nights[0]?.at.toISOString()).toBe('2026-12-25T23:00:00.000Z')
  })
})
