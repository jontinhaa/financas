import { describe, expect, it } from 'vitest'

import { importHashes, importHashInputs } from './hash.ts'
import { sha256Hex } from './testPlatform.ts'
import type { StatementRow } from './types.ts'

const ACCOUNT = '6f1c2a8e-0000-4000-8000-000000000001'

const coffee: StatementRow = {
  occurredOn: '2026-11-03',
  amountCents: -500,
  description: 'CAFÉ DA PRAÇA',
}
const bread: StatementRow = { occurredOn: '2026-11-03', amountCents: -4590, description: 'Padaria' }

describe('importHashInputs', () => {
  it('monta versão, conta, data, valor, descrição normalizada e ordem', () => {
    expect(importHashInputs(ACCOUNT, [coffee])).toEqual([
      `v1|${ACCOUNT}|2026-11-03|-500|cafe da praca|0`,
    ])
  })

  it('dois iguais no mesmo arquivo recebem ordens diferentes', () => {
    const [a, b, c] = importHashInputs(ACCOUNT, [coffee, bread, coffee])
    expect(a?.endsWith('|0')).toBe(true)
    expect(c?.endsWith('|1')).toBe(true)
    expect(b?.endsWith('|0')).toBe(true)
  })

  it('caixa e espaços da descrição não mudam o hash', () => {
    const other = { ...coffee, description: '  cafe   da praça ' }
    expect(importHashInputs(ACCOUNT, [other])).toEqual(importHashInputs(ACCOUNT, [coffee]))
  })

  it('a conta em maiúsculas dá o mesmo texto', () => {
    expect(importHashInputs(ACCOUNT.toUpperCase(), [coffee])).toEqual(
      importHashInputs(ACCOUNT, [coffee]),
    )
  })
})

describe('importHashes', () => {
  it('reimportar dá os mesmos hashes, e cada um tem 64 caracteres hexadecimais', async () => {
    const first = await importHashes(ACCOUNT, [coffee, coffee, bread], sha256Hex)
    const again = await importHashes(ACCOUNT, [coffee, coffee, bread], sha256Hex)
    expect(again).toEqual(first)
    expect(new Set(first).size).toBe(3)
    for (const h of first) expect(h).toMatch(/^[0-9a-f]{64}$/)
  })

  it('um período que se sobrepõe reaproveita os hashes dos dias em comum', async () => {
    const later: StatementRow = { occurredOn: '2026-11-04', amountCents: -100, description: 'Bala' }
    const november = await importHashes(ACCOUNT, [coffee, coffee], sha256Hex)
    const overlap = await importHashes(ACCOUNT, [coffee, coffee, later], sha256Hex)
    expect(overlap.slice(0, 2)).toEqual(november)
  })

  it('outra conta dá outro hash', async () => {
    const [a] = await importHashes(ACCOUNT, [coffee], sha256Hex)
    const [b] = await importHashes('6f1c2a8e-0000-4000-8000-000000000002', [coffee], sha256Hex)
    expect(a).not.toBe(b)
  })
})
