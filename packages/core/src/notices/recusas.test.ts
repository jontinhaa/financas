import { describe, expect, it } from 'vitest'

import { parseBankNotice } from './parseNotice.ts'

/** Toda recusa, em toda posição e em qualquer caixa: nenhuma vira sugestão (falha W4). */
const REFUSALS = ['negada', 'recusada', 'não autorizada', 'não aprovada', 'cancelada', 'estornada']
const SHOPS = ['PADARIA SOL', 'Padaria Sol', 'Mercado do Zé', 'LOJA 24H', 'BAR DA ANA*SP']
const CASES = [
  (s: string) => s,
  (s: string) => s.toLocaleUpperCase('pt-BR'),
  (s: string) => s.replace(/(^|\s)\p{Ll}/gu, (c) => c.toLocaleUpperCase('pt-BR')),
]
const SHAPES = [
  (shop: string, no: string) => `Compra de R$ 50,00 em ${shop} ${no}`,
  (shop: string, no: string) => `Compra de R$ 50,00 em ${shop} - ${no}`,
  (shop: string, no: string) => `Compra de R$ 50,00 em ${shop}, ${no}`,
  (shop: string, no: string) => `Compra de R$ 50,00 em ${shop} (${no})`,
  (shop: string, no: string) => `Compra de R$ 50,00 em ${shop}. ${no}`,
  (shop: string, no: string) => `Compra ${no} de R$ 50,00 em ${shop}`,
  (shop: string, no: string) => `Compra ${no}: R$ 50,00 em ${shop}`,
  (shop: string, no: string) => `Sua compra em ${shop} de R$ 50,00 foi ${no}`,
  (shop: string, no: string) => `Se foi você, tente de novo: compra de R$ 50,00 em ${shop} ${no}`,
  (shop: string, no: string) =>
    `Atenção! Se foi você, tente de novo. Compra de R$ 50,00 em ${shop} ${no}`,
  (shop: string, no: string) => `Oi. Para sua segurança, a compra de R$ 50,00 em ${shop} foi ${no}`,
]

describe('recusa em qualquer lugar do aviso', () => {
  it('nunca vira gasto', () => {
    const wrong = SHAPES.flatMap((shape) =>
      SHOPS.flatMap((shop) =>
        REFUSALS.flatMap((word) => CASES.map((change) => shape(shop, change(word)))),
      ),
    ).filter((text) => parseBankNotice('Banco', text) !== null)
    expect(wrong).toEqual([])
  })

  it('a compra que passou continua entrando em todas as lojas', () => {
    const lost = SHOPS.flatMap((shop) => [
      `Compra de R$ 50,00 em ${shop}`,
      `Compra aprovada de R$ 50,00 em ${shop}`,
      `Compra de R$ 50,00 aprovada em ${shop}. Se não foi você, a compra pode ser cancelada.`,
    ]).filter((text) => parseBankNotice('Banco', text)?.cents !== 5000)
    expect(lost).toEqual([])
  })
})
