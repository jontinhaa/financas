import { daysAway, fullDate, momentText, onDay, onMoment, relativeDay, shortDay } from './days.ts'

const TODAY = '2026-12-25'

describe('dias em palavras', () => {
  it('a abreviação não leva ponto: ele parecia fim de frase', () => {
    expect(shortDay('2026-12-22')).toBe('22 de dez')
    expect(relativeDay('2027-01-05', TODAY)).toBe('5 de jan')
  })

  it('data que vale como nome vai por extenso', () => {
    expect(fullDate('2026-12-25')).toBe('25 de dezembro de 2026')
  })

  it('depois do verbo, a data ganha "em"', () => {
    expect(`venceu ${onDay('2026-12-22', TODAY)}`).toBe('venceu em 22 de dez')
    expect(`venceu ${onDay('2026-12-24', TODAY)}`).toBe('venceu ontem')
  })

  it('ao lado da data, diz quanto falta ou quanto passou', () => {
    expect(
      ['2026-12-22', '2026-12-24', '2026-12-25', '2026-12-26', '2026-12-28'].map((d) =>
        daysAway(d, TODAY),
      ),
    ).toEqual(['há 3 dias', 'desde ontem', 'hoje', 'amanhã', 'em 3 dias'])
  })

  it('com hora, no fuso de Belém; de outro ano, o ano no lugar da hora', () => {
    const now = new Date('2026-12-25T15:00:00Z')
    expect(momentText('2026-12-25T13:15:00Z', now)).toBe('hoje às 10:15')
    // 1h30 em UTC ainda é a noite de ontem em Belém.
    expect(momentText('2026-12-25T01:30:00Z', now)).toBe('ontem às 22:30')
    expect(`conectado ${onMoment('2026-12-08T13:15:00Z', now)}`).toBe(
      'conectado em 8 de dez às 10:15',
    )
    expect(`conectado ${onMoment('2026-12-25T13:15:00Z', now)}`).toBe('conectado hoje às 10:15')
    expect(momentText('2025-12-08T13:15:00Z', now)).toBe('8 de dez de 2025')
  })
})
