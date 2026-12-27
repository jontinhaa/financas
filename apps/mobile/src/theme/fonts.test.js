/* global describe, it, expect */
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'

const folder = path.join(__dirname, '../../assets/fonts')

describe('fontes do APK', () => {
  it('são TrueType de verdade: com WOFF2 dentro, o Android fecha o app ao abrir', () => {
    const files = readdirSync(folder).filter((name) => name.endsWith('.ttf'))
    expect(files).toHaveLength(6)
    for (const name of files) {
      expect(readFileSync(path.join(folder, name)).subarray(0, 4).toString('hex')).toBe('00010000')
    }
  })
})
