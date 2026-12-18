import { describe, expect, it } from 'vitest'

import { missingInstallments, type CardData } from './derive.ts'
import { ACC, row } from './test-input.ts'

describe('missingInstallments', () => {
  it('a data projetada fica dentro da fatura em que a parcela cai', () => {
    // Fecha dia 28. A compra de 30/01 cai na fatura que fecha em 28/02; a
    // parcela 2 vai para a que fecha em 28/03, e 30/01 + 1 mês daria 28/02,
    // que é da fatura anterior. A data sobe para a abertura da fatura certa.
    const card = {
      cycle: { closingDay: 28, dueDay: 5 },
      rows: [
        row('2027-01-30', -3_000, {
          accountId: ACC.card,
          installmentGroupId: 'g1',
          installmentNumber: 1,
          installmentCount: 3,
        }),
      ],
    } as unknown as CardData
    const missing = missingInstallments(card)
    expect(missing.map((m) => [m.on, m.opensOn, m.closesOn])).toEqual([
      ['2027-02-28', '2027-02-28', '2027-03-28'],
      ['2027-03-30', '2027-03-28', '2027-04-28'],
    ])
  })
})
