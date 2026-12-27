import { describe, expect, it } from 'vitest'

import {
  duplicateSearchWindow,
  findChangedRepeats,
  findLikelyManualDuplicates,
  type DuplicateCandidate,
} from './duplicates.ts'

const t = (
  id: string,
  occurredOn: string,
  amountCents = -3200,
  accountId = 'inter',
): DuplicateCandidate => ({
  id,
  accountId,
  amountCents,
  occurredOn,
})

describe('findLikelyManualDuplicates', () => {
  it('casa mesma conta e valor em até 3 dias, inclusive virando o mês', () => {
    const result = findLikelyManualDuplicates([t('imp', '2026-12-01')], [t('man', '2026-11-28')])
    expect(result).toEqual(new Map([['imp', 'man']]))
  })

  it('não casa com 4 dias, outra conta ou outro valor', () => {
    const manual = [
      t('longe', '2026-11-27'),
      t('conta', '2026-12-01', -3200, 'itau'),
      t('valor', '2026-12-01', -3100),
    ]
    expect(findLikelyManualDuplicates([t('imp', '2026-12-01')], manual).size).toBe(0)
  })

  it('cada manual serve a um importado só, e o mais próximo vem primeiro', () => {
    const imported = [t('cafe1', '2026-11-03'), t('cafe2', '2026-11-05')]
    const manual = [t('manual', '2026-11-05')]
    expect(findLikelyManualDuplicates(imported, manual)).toEqual(new Map([['cafe2', 'manual']]))
  })

  it('dois importados e dois manuais iguais formam dois pares', () => {
    const imported = [t('i1', '2026-11-03'), t('i2', '2026-11-03')]
    const manual = [t('m1', '2026-11-03'), t('m2', '2026-11-04')]
    const result = findLikelyManualDuplicates(imported, manual)
    expect(result.size).toBe(2)
    expect(new Set(result.values())).toEqual(new Set(['m1', 'm2']))
  })
})

describe('duplicateSearchWindow', () => {
  it('contas dos importados e o período com 3 dias de folga', () => {
    expect(
      duplicateSearchWindow([
        t('a', '2026-12-30', -1, 'itau'),
        t('b', '2026-11-29'),
        t('c', '2026-12-01'),
      ]),
    ).toEqual({ accountIds: ['inter', 'itau'], from: '2026-11-26', to: '2027-01-02' })
  })

  it('sem importados, nada a procurar', () => {
    expect(duplicateSearchWindow([])).toBeNull()
  })
})

describe('findChangedRepeats', () => {
  const file = (description: string, amountCents = -3000, occurredOn = '2026-12-01') => ({
    description,
    amountCents,
    occurredOn,
  })
  const saved = (bankDescription: string, amountCents = -3000) => ({
    ...file('renomeado', amountCents),
    bankDescription,
  })

  it('aponta a mesma compra com o texto mudado pelo banco', () => {
    expect(
      findChangedRepeats(
        [
          file('COMPRA PADARIA SOL BELEM'),
          file('Outra', -100),
          file('Padaria', -3000, '2026-12-02'),
        ],
        [saved('PADARIA SOL')],
      ),
    ).toEqual([0])
  })

  it('texto igual é com o hash; a segunda igual do dia é nova', () => {
    expect(
      findChangedRepeats([file('Padaria Sol'), file('Padaria Sol')], [saved('PADARIA SOL')]),
    ).toEqual([])
  })

  it('cada uma que já existe segura uma só', () => {
    expect(findChangedRepeats([file('A'), file('B')], [saved('C')])).toEqual([0])
  })
})
