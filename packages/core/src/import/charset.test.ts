import { describe, expect, it } from 'vitest'

import { detectCharset, isValidUtf8, stripBom } from './charset.ts'
import { latin1Bytes, utf8Bytes } from './testPlatform.ts'

describe('isValidUtf8', () => {
  it('aceita ASCII e acentos em UTF-8', () => {
    expect(isValidUtf8(utf8Bytes('Padaria São José 😀'))).toBe(true)
  })

  it('recusa acento em Latin-1', () => {
    expect(isValidUtf8(latin1Bytes('São'))).toBe(false)
  })

  it('recusa sequência cortada no fim e forma longa', () => {
    expect(isValidUtf8(Uint8Array.from([0x61, 0xc3]))).toBe(false)
    expect(isValidUtf8(Uint8Array.from([0xc0, 0xaf]))).toBe(false)
    expect(isValidUtf8(Uint8Array.from([0xe0, 0x80, 0xaf]))).toBe(false)
    expect(isValidUtf8(Uint8Array.from([0xed, 0xa0, 0x80]))).toBe(false)
  })
})

describe('detectCharset', () => {
  it('OFX SGML com CHARSET:1252 é Windows-1252', () => {
    expect(detectCharset(latin1Bytes('OFXHEADER:100\nCHARSET:1252\n<OFX>Ação'))).toBe(
      'windows-1252',
    )
  })

  it('OFX XML com encoding UTF-8 é UTF-8', () => {
    expect(detectCharset(utf8Bytes('<?xml version="1.0" encoding="UTF-8"?><OFX>Ação'))).toBe(
      'utf-8',
    )
  })

  it('declaração UTF-8 que os bytes contradizem cai no 1252', () => {
    expect(detectCharset(latin1Bytes('<?xml version="1.0" encoding="UTF-8"?><OFX>Ação'))).toBe(
      'windows-1252',
    )
  })

  it('sem declaração, decide pelos bytes', () => {
    expect(detectCharset(utf8Bytes('data;valor\n01/01/2026;Café;-1,00'))).toBe('utf-8')
    expect(detectCharset(latin1Bytes('data;valor\n01/01/2026;Café;-1,00'))).toBe('windows-1252')
  })
})

describe('stripBom', () => {
  it('tira o BOM do começo', () => {
    expect(stripBom('﻿data')).toBe('data')
    expect(stripBom('data')).toBe('data')
  })
})
