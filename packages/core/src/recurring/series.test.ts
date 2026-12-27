import { describe, expect, it } from 'vitest'

import {
  detectSeries,
  looksLikeInstallment,
  seriesKeyOf,
  yearlyReserve,
  type SeriesRow,
} from './series.ts'

const ACCOUNT = 'conta-1'
let seq = 0
function charge(occurredOn: string, amountCents: number, description: string): SeriesRow {
  seq += 1
  return {
    id: `t${String(seq).padStart(3, '0')}`,
    accountId: ACCOUNT,
    occurredOn,
    amountCents: -amountCents,
    description,
    transferId: null,
    installmentGroupId: null,
    onCard: false,
  }
}

const TODAY = '2026-12-13'

describe('detectSeries: valor que muda e assinatura escondida (ADR 0047)', () => {
  it('conta de luz de 120 a 210 é conta do mês, com valor típico e sem aviso de aumento', () => {
    const [series] = detectSeries(
      [
        charge('2026-10-08', 12000, 'EQUATORIAL ENERGIA PA'),
        charge('2026-11-09', 21000, 'EQUATORIAL ENERGIA PA'),
        charge('2026-12-08', 15500, 'EQUATORIAL ENERGIA PA'),
      ],
      TODAY,
    )
    expect(series).toMatchObject({ variable: true, typicalCents: 15500, priceChange: null })
  })

  it('sem palavra de conta de consumo, pede quatro meses seguidos', () => {
    const rows = [
      charge('2026-09-10', 9000, 'CLINICA DO BAIRRO'),
      charge('2026-10-10', 14000, 'CLINICA DO BAIRRO'),
      charge('2026-11-10', 11000, 'CLINICA DO BAIRRO'),
      charge('2026-12-10', 17000, 'CLINICA DO BAIRRO'),
    ]
    expect(detectSeries(rows.slice(1), TODAY)).toEqual([])
    expect(detectSeries(rows, TODAY)[0]).toMatchObject({ variable: true })
  })

  it('Pix para pessoa com valor pulando não vira conta', () => {
    const rows = ['2026-09-10', '2026-10-10', '2026-11-10', '2026-12-10'].map((on, i) =>
      charge(on, 5000 + i * 3000, 'PIX ENVIADO MARIA LIMA'),
    )
    expect(detectSeries(rows, TODAY)).toEqual([])
  })

  it('compra avulsa na mesma loja não esconde a assinatura', () => {
    const [series, ...rest] = detectSeries(
      [
        charge('2026-10-05', 1990, 'LOJA AMAZON'),
        charge('2026-11-05', 1990, 'LOJA AMAZON'),
        charge('2026-11-28', 15000, 'LOJA AMAZON'),
        charge('2026-12-05', 1990, 'LOJA AMAZON'),
        charge('2026-12-08', 7300, 'LOJA AMAZON'),
      ],
      TODAY,
    )
    expect(rest).toEqual([])
    expect(series).toMatchObject({ typicalCents: 1990, variable: false, nextOn: '2027-01-05' })
  })

  it('mercado da semana, com valores variados, continua de fora', () => {
    const rows = Array.from({ length: 16 }, (_, i) =>
      charge(
        new Date(Date.UTC(2026, 11, 12 - i * 7)).toISOString().slice(0, 10),
        8000 + ((i * 3700) % 11000),
        'MERCADO CENTRAL',
      ),
    )
    expect(detectSeries(rows, TODAY)).toEqual([])
  })
})

describe('detectSeries: mensais', () => {
  it('acha a assinatura com 3 cobranças por mês, mesmo com o código do banco mudando', () => {
    const [series, ...rest] = detectSeries(
      [
        charge('2026-09-05', 2190, 'PG *SPOTIFY 0905'),
        charge('2026-10-05', 2190, 'PG *SPOTIFY 1005'),
        charge('2026-11-06', 2190, 'PG *SPOTIFY 1106'),
        charge('2026-12-05', 2390, 'PG *SPOTIFY 1205'),
      ],
      TODAY,
    )
    expect(rest).toEqual([])
    expect(series?.cadence).toBe('monthly')
    expect(series?.seriesKey).toBe('spotify')
    expect(series?.charges).toHaveLength(4)
    expect(series?.nextOn).toBe('2027-01-05')
    expect(series?.priceChange?.from.amountCents).toBe(2190)
    expect(series?.priceChange?.to.amountCents).toBe(2390)
    expect(series?.isNew).toBe(false)
  })

  it('duas cobranças com um mês entre elas e nada antes: assinatura nova', () => {
    const [series] = detectSeries(
      [charge('2026-11-03', 2990, 'MAX STREAMING'), charge('2026-12-03', 2990, 'MAX STREAMING')],
      TODAY,
    )
    expect(series?.isNew).toBe(true)
    expect(series?.priceChange).toBeNull()
  })

  it('depois de um aumento grande, a série continua (degrau de preço)', () => {
    const [series] = detectSeries(
      [
        charge('2026-08-10', 3990, 'NETFLIX.COM'),
        charge('2026-09-10', 3990, 'NETFLIX.COM'),
        charge('2026-10-10', 3990, 'NETFLIX.COM'),
        charge('2026-11-10', 5590, 'NETFLIX.COM'),
        charge('2026-12-10', 5590, 'NETFLIX.COM'),
      ],
      TODAY,
    )
    expect(series?.cadence).toBe('monthly')
    expect(series?.priceChange).toBeNull()
  })

  it('o mês promocional no começo não desfaz a série', () => {
    const [series] = detectSeries(
      [
        charge('2026-09-05', 199, 'SPOTIFY'),
        charge('2026-10-05', 2190, 'SPOTIFY'),
        charge('2026-11-05', 2190, 'SPOTIFY'),
        charge('2026-12-05', 2190, 'SPOTIFY'),
      ],
      TODAY,
    )
    expect(series?.charges).toHaveLength(4)
  })

  it('uma duplicata antiga não esconde a assinatura', () => {
    const [series] = detectSeries(
      [
        charge('2026-07-05', 2190, 'SPOTIFY'),
        charge('2026-07-06', 2190, 'SPOTIFY'),
        charge('2026-08-05', 2190, 'SPOTIFY'),
        charge('2026-09-05', 2190, 'SPOTIFY'),
        charge('2026-10-05', 2190, 'SPOTIFY'),
      ],
      '2026-10-20',
    )
    expect(series?.charges.map((c) => c.occurredOn)).toEqual([
      '2026-07-06',
      '2026-08-05',
      '2026-09-05',
      '2026-10-05',
    ])
  })

  it('duas idas ao restaurante com valores diferentes não são "assinatura nova"', () => {
    expect(
      detectSeries(
        [
          charge('2026-11-08', 8400, 'Restaurante Sol'),
          charge('2026-12-08', 9100, 'Restaurante Sol'),
        ],
        TODAY,
      ),
    ).toEqual([])
  })

  it('mercado da semana não é assinatura', () => {
    const rows = [
      '2026-09-02',
      '2026-09-09',
      '2026-10-02',
      '2026-10-15',
      '2026-11-02',
      '2026-12-02',
    ].map((d) => charge(d, 30000, 'Mercado Bom Preço'))
    expect(detectSeries(rows, TODAY)).toEqual([])
  })

  it('valor que varia muito não vira série', () => {
    expect(
      detectSeries(
        [
          charge('2026-09-10', 5000, 'Posto Shell'),
          charge('2026-10-10', 20000, 'Posto Shell'),
          charge('2026-11-10', 9000, 'Posto Shell'),
        ],
        TODAY,
      ),
    ).toEqual([])
  })

  it('assinatura que parou de cobrar sai da lista', () => {
    expect(
      detectSeries(
        [
          charge('2026-06-01', 3990, 'Academia Forte'),
          charge('2026-07-01', 3990, 'Academia Forte'),
          charge('2026-08-01', 3990, 'Academia Forte'),
        ],
        TODAY,
      ),
    ).toEqual([])
  })

  it('ignora transferência, parcela e entrada', () => {
    const rows = ['2026-10-05', '2026-11-05', '2026-12-05'].map((d) => ({
      ...charge(d, 10000, 'Loja Parcelada'),
      installmentGroupId: 'g1',
    }))
    expect(detectSeries(rows, TODAY)).toEqual([])
  })
})

describe('detectSeries: pessoa, parcela e chave', () => {
  it('aluguel por Pix vira série só com 3 meses e valor quase igual', () => {
    const rent = ['2026-09-10', '2026-10-10', '2026-11-10'].map((d) =>
      charge(d, 150000, 'PIX ENVIADO Fulano de Tal'),
    )
    const [series] = detectSeries(rent, TODAY)
    expect(series?.toPerson).toBe(true)
    expect(series?.cadence).toBe('monthly')
    expect(
      detectSeries(
        [
          charge('2026-11-10', 5000, 'PIX ENVIADO Beltrano'),
          charge('2026-12-10', 5000, 'PIX ENVIADO Beltrano'),
        ],
        TODAY,
      ),
    ).toEqual([])
    expect(
      detectSeries(
        ['2026-09-10', '2026-10-10', '2026-11-10'].map((d, i) =>
          charge(d, 10000 + i * 3000, 'PIX ENVIADO Ciclano'),
        ),
        TODAY,
      ),
    ).toEqual([])
  })

  it('parcela no texto do cartão não é assinatura; no Pix, 05/11 é data', () => {
    expect(looksLikeInstallment('LOJA AZUL 02/10')).toBe(true)
    expect(looksLikeInstallment('LOJA AZUL PARC 12/12')).toBe(true)
    expect(looksLikeInstallment('LOJA AZUL 13/10')).toBe(false)
    expect(looksLikeInstallment('PIX 05/11/2026 Padaria')).toBe(false)
    const rows = [
      ['2026-10-05', 'LOJA AZUL 01/03'],
      ['2026-11-05', 'LOJA AZUL 02/03'],
      ['2026-12-05', 'LOJA AZUL 03/03'],
    ].map(([d = '', text]) => ({ ...charge(d, 10000, text ?? ''), onCard: true }))
    expect(detectSeries(rows, TODAY)).toEqual([])
  })

  it('a chave tira o prefixo do adquirente e o da operação', () => {
    expect(seriesKeyOf('PG *NETFLIX.COM')).toBe('netflix com')
    expect(seriesKeyOf('Compra PAYPAL *SPOTIFY')).toBe('spotify')
    expect(seriesKeyOf('IFD*RESTAURANTE BOM')).toBe('restaurante bom')
    expect(seriesKeyOf('PG *')).toBeNull()
  })
})

describe('detectSeries: anuais', () => {
  it('uma cobrança de IPVA já vira sugestão de conta do ano', () => {
    const [series] = detectSeries(
      [charge('2026-01-20', 126000, 'DETRAN PA IPVA 2026')],
      '2026-07-10',
    )
    expect(series?.cadence).toBe('yearly')
    expect(series?.fromKeyword).toBe(true)
    expect(series?.nextOn).toBe('2027-01-20')
  })

  it('compra única sem palavra de conta anual não vira nada', () => {
    expect(detectSeries([charge('2026-01-20', 126000, 'Loja de Móveis')], '2026-07-10')).toEqual([])
  })

  it('acha a conta do ano e quanto guardar por mês', () => {
    const [series] = detectSeries(
      [
        charge('2025-01-15', 120000, 'DETRAN PA IPVA'),
        charge('2026-01-14', 126000, 'DETRAN PA IPVA'),
      ],
      '2026-07-10',
    )
    expect(series?.cadence).toBe('yearly')
    expect(series?.nextOn).toBe('2027-01-14')
    expect(series && yearlyReserve(series, '2026-07-10')).toEqual({
      months: 6,
      monthlyCents: 21000,
    })
  })
})
