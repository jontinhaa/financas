import { describe, expect, it } from 'vitest'

import { SHARE_ACTION } from '../share/shareInbox.ts'
import { PWA_MANIFEST } from './manifest.ts'

describe('share_target do manifest (fatia 13b)', () => {
  const target = PWA_MANIFEST.share_target

  it('é POST: o texto compartilhado nunca vai na URL', () => {
    expect(target?.method).toBe('POST')
    expect(target?.enctype).toBe('application/x-www-form-urlencoded')
    expect(target?.action).toBe(SHARE_ACTION)
  })

  it('aceita só texto: sem arquivos (imagem e PDF de comprovante ficam de fora)', () => {
    expect(target?.params).toEqual({ title: 'title', text: 'text' })
    expect(target?.params).not.toHaveProperty('files')
    expect(target?.params).not.toHaveProperty('url')
  })
})
