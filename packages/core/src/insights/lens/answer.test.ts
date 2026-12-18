import { describe, expect, it } from 'vitest'

import { CATALOG } from '../catalog.ts'
import {
  LENS_CANDIDATES,
  lensCandidates,
  localLensAnswer,
  periodFromQuestion,
  settleLens,
  type RawLensAnswer,
} from './answer.ts'

const ALL = CATALOG.map((entry) => entry.id)
// Todas as telas reais estão prontas; a regra da tela "soon" é conferida num catálogo de teste.
const WITH_SOON = CATALOG.map((entry) =>
  entry.id === 'calendario-de-calor' ? { ...entry, status: 'soon' as const } : entry,
)
const raw = (patch: Partial<RawLensAnswer>): RawLensAnswer => ({
  match: null,
  coverage: 'none',
  alternatives: [],
  excluded: null,
  period: null,
  ...patch,
})

describe('settleLens', () => {
  it('mantém uma resposta exata de tela pronta', () => {
    expect(
      settleLens(
        raw({ match: 'fatura', coverage: 'exact', alternatives: ['credito'] }),
        ALL,
        CATALOG,
      ),
    ).toEqual({
      match: 'fatura',
      coverage: 'exact',
      alternatives: ['credito'],
      excluded: null,
      period: null,
    })
  })

  it('descarta id fora das candidatas e id que não existe', () => {
    const answer = settleLens(
      raw({
        match: 'fatura',
        coverage: 'exact',
        alternatives: ['credito', 'tela-inventada', 'orcamento'],
      }),
      ['credito', 'orcamento'],
      CATALOG,
    )
    expect(answer.match).toBeNull()
    expect(answer.coverage).toBe('none')
    expect(answer.alternatives).toEqual(['credito', 'orcamento'])
  })

  it('rebaixa "exact" sem match para "none"', () => {
    expect(settleLens(raw({ coverage: 'exact' }), ALL, CATALOG).coverage).toBe('none')
  })

  it('rebaixa tela "soon" de "exact" para "partial"', () => {
    const answer = settleLens(
      raw({ match: 'calendario-de-calor', coverage: 'exact' }),
      ALL,
      WITH_SOON,
    )
    expect(answer).toMatchObject({ match: 'calendario-de-calor', coverage: 'partial' })
  })

  it('match em tela excluída vira "none" com o motivo', () => {
    const answer = settleLens(raw({ match: 'horario-do-dia', coverage: 'exact' }), ALL, CATALOG)
    expect(answer).toMatchObject({ match: null, coverage: 'none', excluded: 'horario-do-dia' })
  })

  it('excluded só aceita tela que foi mesmo excluída', () => {
    expect(settleLens(raw({ excluded: 'fatura' }), ALL, CATALOG).excluded).toBeNull()
  })

  it('"none" com match passa o match para as parecidas', () => {
    const answer = settleLens(
      raw({ match: 'fatura', coverage: 'none', alternatives: ['credito'] }),
      ALL,
      CATALOG,
    )
    expect(answer).toMatchObject({
      match: null,
      coverage: 'none',
      alternatives: ['fatura', 'credito'],
    })
  })

  it('parecidas sem repetir, sem o match, sem excluída e até 3', () => {
    const answer = settleLens(
      raw({
        match: 'fatura',
        coverage: 'partial',
        alternatives: [
          'fatura',
          'credito',
          'credito',
          'horario-do-dia',
          'orcamento',
          'raio-x',
          'a-receber',
        ],
      }),
      ALL,
      CATALOG,
    )
    expect(answer.alternatives).toEqual(['credito', 'orcamento', 'raio-x'])
  })

  it('period só fica se a tela tiver o filtro', () => {
    expect(
      settleLens(raw({ match: 'pizza-do-mes', coverage: 'partial', period: 'year' }), ALL, CATALOG)
        .period,
    ).toBe('year')
    expect(
      settleLens(raw({ match: 'fatura', coverage: 'exact', period: 'year' }), ALL, CATALOG).period,
    ).toBeNull()
  })
})

describe('periodFromQuestion', () => {
  it('lê o período só quando ele foi dito', () => {
    expect(periodFromQuestion('gastos dessa semana')).toBe('week')
    expect(periodFromQuestion('qual dia da semana eu mais gasto')).toBeNull()
    expect(periodFromQuestion('pizza do mês')).toBe('month')
    expect(periodFromQuestion('gastei mais que mês passado?')).toBeNull()
    expect(periodFromQuestion('maior compra do ano')).toBe('year')
    expect(periodFromQuestion('quanto gastei em 2026')).toBe('year')
    expect(periodFromQuestion('mesmo mês do ano passado')).toBeNull()
    expect(periodFromQuestion('recordes de todos os tempos')).toBe('all')
    expect(periodFromQuestion('fatura do cartão')).toBeNull()
  })
})

describe('localLensAnswer', () => {
  it('é exato só quando a pergunta é exemplo de tela pronta', () => {
    expect(localLensAnswer('ver a fatura do cartão', CATALOG)).toMatchObject({
      match: 'fatura',
      coverage: 'exact',
    })
  })

  it('exemplo de tela pronta do pedido original é exato', () => {
    expect(localLensAnswer('qual foi meu dia mais gastão?', CATALOG)).toMatchObject({
      match: 'calendario-de-calor',
      coverage: 'exact',
    })
  })

  it('exemplo de tela "soon" fica parcial', () => {
    expect(localLensAnswer('qual foi meu dia mais gastão?', WITH_SOON)).toMatchObject({
      match: 'calendario-de-calor',
      coverage: 'partial',
    })
  })

  it('pergunta de tela excluída aponta o motivo e as parecidas', () => {
    const answer = localLensAnswer('a que horas eu mais gasto?', CATALOG)
    expect(answer.coverage).toBe('none')
    expect(answer.excluded).toBe('horario-do-dia')
    expect(answer.alternatives.length).toBeGreaterThan(0)
    expect(answer.alternatives).not.toContain('horario-do-dia')
  })

  it('sem nada parecido, devolve nenhum', () => {
    expect(localLensAnswer('cotação do dólar hoje', CATALOG)).toEqual({
      match: null,
      coverage: 'none',
      alternatives: [],
      excluded: null,
      period: null,
    })
  })
})

describe('lensCandidates', () => {
  it('manda no máximo 12 candidatas', () => {
    expect(lensCandidates('quanto gastei com cartão no mês', CATALOG).length).toBeLessThanOrEqual(
      LENS_CANDIDATES,
    )
  })
})
