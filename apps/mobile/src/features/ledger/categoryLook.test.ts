import { artOf } from '../plans/wishArt.ts'
import { lookOf } from './categoryLook.ts'

describe('cara das categorias e dos desejos', () => {
  it('mesma categoria, mesma cor, com ou sem acento', () => {
    expect(lookOf({ name: 'Saúde', kind: 'expense' }).tint).toBe(
      lookOf({ name: 'saude', kind: 'expense' }).tint,
    )
    expect(lookOf({ name: 'Presentes', kind: 'expense' })).toEqual(
      lookOf({ name: 'Presentes', kind: 'expense' }),
    )
  })

  it('desenho pelo nome do desejo, só com a palavra inteira', () => {
    expect(artOf('Carro usado')).toBe('car')
    expect(artOf('Moto pra trabalhar')).toBe('motorcycle')
    expect(artOf('dois notebooks')).toBe('laptop')
    expect(artOf('Viagem a Belém')).toBe('trip')
    expect(artOf('Golpe de sorte')).toBe('bag')
    expect(artOf('Férias em Alter do Chão')).toBe('trip')
  })
})
