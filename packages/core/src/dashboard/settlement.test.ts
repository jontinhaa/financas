import { describe, expect, it } from 'vitest'

import { settlementSuggestions, SETTLEMENT_WINDOW_DAYS } from './settlement.ts'

const bia = { id: 'r1', debtorName: 'Bia', amountCents: 4000, expenseOn: '2026-12-10' }
const lia = { id: 'r2', debtorName: 'Lia Moraes', amountCents: 4000, expenseOn: '2026-12-11' }
const pix = (id: string, occurredOn: string, description = 'PIX RECEBIDO', amountCents = 4000) => ({
  id,
  amountCents,
  occurredOn,
  description,
})

describe('settlementSuggestions', () => {
  it('sugere a entrada de mesmo valor que chegou depois do gasto', () => {
    expect(settlementSuggestions([bia], [pix('t1', '2026-12-14')])).toEqual([
      { incomeId: 't1', reimbursementIds: ['r1'] },
    ])
  })

  it('ignora valor diferente, entrada antes do gasto e entrada fora da janela', () => {
    expect(
      settlementSuggestions(
        [bia],
        [pix('t1', '2026-12-14', 'PIX', 4001), pix('t2', '2026-12-09'), pix('t3', '2027-03-01')],
      ),
    ).toEqual([])
    expect(SETTLEMENT_WINDOW_DAYS).toBe(60)
  })

  it('não repete o par que a pessoa disse que não é', () => {
    expect(
      settlementSuggestions([bia], [pix('t1', '2026-12-14')], { dismissed: new Set(['r1:t1']) }),
    ).toEqual([])
  })

  it('não usa entrada que já quitou outro reembolso', () => {
    expect(
      settlementSuggestions([bia], [pix('t1', '2026-12-14')], { usedIncomeIds: new Set(['t1']) }),
    ).toEqual([])
  })

  it('com duas pessoas no mesmo valor, pergunta de quem é', () => {
    expect(settlementSuggestions([bia, lia], [pix('t1', '2026-12-14')])).toEqual([
      { incomeId: 't1', reimbursementIds: ['r1', 'r2'] },
    ])
  })

  it('o nome na descrição do Pix escolhe a pessoa', () => {
    expect(
      settlementSuggestions([bia, lia], [pix('t1', '2026-12-14', 'PIX RECEBIDO LIA M SOUZA')]),
    ).toEqual([{ incomeId: 't1', reimbursementIds: ['r2'] }])
  })

  it('cada reembolso entra em uma pergunta só, e a próxima entrada fica para o próximo', () => {
    expect(
      settlementSuggestions(
        [bia, lia],
        [pix('t2', '2026-12-15', 'PIX RECEBIDO BIA'), pix('t1', '2026-12-14', 'PIX RECEBIDO LIA')],
      ),
    ).toEqual([
      { incomeId: 't1', reimbursementIds: ['r2'] },
      { incomeId: 't2', reimbursementIds: ['r1'] },
    ])
  })

  it('dois reembolsos da mesma pessoa no mesmo valor viram uma opção, o mais antigo', () => {
    const bia2 = { ...bia, id: 'r3', expenseOn: '2026-12-12' }
    expect(settlementSuggestions([bia2, bia], [pix('t1', '2026-12-14')])).toEqual([
      { incomeId: 't1', reimbursementIds: ['r1'] },
    ])
  })
})
