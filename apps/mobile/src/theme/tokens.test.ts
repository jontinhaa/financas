import { type } from './tokens.ts'

/** Só algarismo: nada desce da linha. */
const ONLY_NUMBERS = new Set(['hero', 'heroSmall'])

it('a altura da linha cabe a perna do "g" e do "ç" em todo estilo de texto', () => {
  // A Inter pede 1,21 do tamanho; abaixo disso o Android corta a letra.
  for (const [name, style] of Object.entries(type)) {
    if (ONLY_NUMBERS.has(name)) continue
    expect([name, style.lineHeight / style.fontSize >= 1.2]).toEqual([name, true])
  }
})
