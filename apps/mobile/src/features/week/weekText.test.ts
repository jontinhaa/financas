import { spanText } from './weekText.ts'

it('o mês aparece uma vez só, a não ser quando a semana vira o mês', () => {
  expect(spanText('2026-12-21', '2026-12-25')).toBe('21 a 25 de dez')
  expect(spanText('2026-12-28', '2027-01-03')).toBe('28 de dez a 3 de jan')
})
