import { describe, expect, it } from 'vitest'

import type { AppSupabaseClient } from '../lib/supabaseTypes.ts'
import { createSupabaseReleaseGateway, mergeReleases } from './release.ts'

const row = (code: number, notes: string[], required = false) => ({
  version_code: code,
  version: `0.${String(code)}.0`,
  notes,
  size_bytes: code * 10,
  sha256: 'a'.repeat(64),
  required,
})

describe('versão nova', () => {
  it('quem pulou versões vê tudo, e uma obrigatória no meio obriga', () => {
    expect(mergeReleases([row(6, ['B', 'A'], true), row(7, ['C', 'A'])])).toEqual({
      versionCode: 7,
      version: '0.7.0',
      notes: ['C', 'A', 'B'],
      sizeBytes: 70,
      sha256: 'a'.repeat(64),
      required: true,
    })
    expect(mergeReleases([])).toBeNull()
  })

  it('sem internet ou com o servidor antigo, é como se não houvesse', async () => {
    const down = createSupabaseReleaseGateway({
      rpc: () => Promise.reject(new Error('rede')),
      storage: {
        from: () => ({
          createSignedUrl: () => Promise.resolve({ data: null, error: new Error('não') }),
        }),
      },
    } as unknown as AppSupabaseClient)
    expect(await down.newer('teste', 1)).toBeNull()
    expect(await down.downloadUrl('teste', 2)).toBeNull()
  })
})
