import { nativeImportPlatform } from './importPlatform.ts'

describe('leitura do extrato no aparelho', () => {
  it('lê cada byte do Windows-1252 igual ao navegador', () => {
    const all = Uint8Array.from({ length: 256 }, (_, i) => i)
    expect(nativeImportPlatform.decode(all, 'windows-1252')).toBe(
      new TextDecoder('windows-1252').decode(all),
    )
  })

  it('lê UTF-8 com acento', () => {
    const bytes = new TextEncoder().encode('Açaí da praça')
    expect(nativeImportPlatform.decode(bytes, 'utf-8')).toBe('Açaí da praça')
  })
})
