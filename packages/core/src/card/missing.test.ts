import { describe, expect, it } from 'vitest'

import { missingInstallmentsOf, type InstallmentEntry } from './missing.ts'

const CYCLE = { closingDay: 3, dueDay: 10 }
const part = (number: number, imported?: boolean): InstallmentEntry => ({
  occurredOn: `2026-1${String(number - 1)}-10`,
  amountCents: -10000,
  transferId: null,
  installmentGroupId: 'g',
  installmentNumber: number,
  installmentCount: 5,
  ...(imported !== undefined && { imported }),
})

describe('missingInstallmentsOf', () => {
  it('compra do banco: as que ainda não vieram continuam devidas', () => {
    expect(missingInstallmentsOf([part(1, true), part(2, true)], CYCLE)).toHaveLength(3)
  })

  it('lançada à mão: a parcela apagada foi antecipada e não volta', () => {
    expect(missingInstallmentsOf([part(1, false), part(2, false)], CYCLE)).toEqual([])
  })

  it('à mão e depois casada com o extrato: vale a regra do banco', () => {
    expect(missingInstallmentsOf([part(1, true), part(2, false)], CYCLE)).toHaveLength(3)
  })
})
