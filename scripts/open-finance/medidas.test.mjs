// Dados inventados: nenhum valor, data ou id vem de conta real.
import { describe, expect, it } from 'vitest'
import {
  casarComOfx,
  compararDatasCartao,
  compararRetratos,
  conferirFaturas,
  conferirParcelas,
  diaLocal,
  normalizarTransacao,
  paraCentavos,
  perfilConta,
  retrato,
  unidadeProvavel,
} from './medidas.mjs'

const BANCO = { id: 'acc-banco', type: 'BANK', itemId: 'item-1' }
const CARTAO = { id: 'acc-cartao', type: 'CREDIT', itemId: 'item-1' }

/** @param {Partial<import('./medidas.mjs').TransacaoPluggy>} extra */
function tx(extra) {
  return {
    id: 't1',
    date: '2026-11-10T00:00:00.000Z',
    amount: -12.5,
    status: 'POSTED',
    type: 'DEBIT',
    createdAt: '2026-11-10T08:00:00.000Z',
    updatedAt: '2026-11-10T08:00:00.000Z',
    ...extra,
  }
}

describe('paraCentavos', () => {
  it('lê o número pelo texto, sem float acumulado', () => {
    expect(paraCentavos(-212.45)).toBe(-21245)
    expect(paraCentavos(0.1 + 0.2 - 0.3 + 75)).toBe(7500)
    expect(paraCentavos(10000.76)).toBe(1000076)
    expect(paraCentavos(32)).toBe(3200)
  })

  it('recusa fração de centavo, notação exponencial e o que não é número', () => {
    expect(paraCentavos(1.005)).toBeNull()
    expect(paraCentavos(1e-7)).toBeNull()
    expect(paraCentavos(1e21)).toBeNull()
    expect(paraCentavos('12.50')).toBeNull()
    expect(paraCentavos(Number.NaN)).toBeNull()
  })
})

describe('diaLocal', () => {
  it('meia-noite UTC: o texto diz um dia, Belém diz o anterior', () => {
    expect(diaLocal('2026-11-10T00:00:00.000Z')).toEqual({
      recorte: '2026-11-10',
      belem: '2026-11-09',
      horaUtc: 0,
    })
  })

  it('03:00 UTC é meia-noite em Belém: os dois concordam', () => {
    expect(diaLocal('2026-11-10T03:00:00.000Z')).toEqual({
      recorte: '2026-11-10',
      belem: '2026-11-10',
      horaUtc: 3,
    })
  })

  it('data inválida vira null', () => {
    expect(diaLocal('ontem')).toBeNull()
  })
})

describe('normalizarTransacao', () => {
  it('conta corrente mantém o sinal (negativo = saída)', () => {
    const t = normalizarTransacao(tx({}), BANCO)
    expect(t).toMatchObject({ amountCents: -1250, date: '2026-11-10', sinalConfere: true })
  })

  it('cartão inverte: positivo na Pluggy é despesa', () => {
    const t = normalizarTransacao(tx({ amount: 80, type: 'DEBIT' }), CARTAO)
    expect(t.amountCents).toBe(-8000)
    expect(t.sinalConfere).toBe(true)
  })

  it('pagamento no cartão (negativo na Pluggy) vira entrada', () => {
    const t = normalizarTransacao(tx({ amount: -500, type: 'CREDIT' }), CARTAO)
    expect(t.amountCents).toBe(50000)
    expect(t.sinalConfere).toBe(true)
  })

  it('marca quando o sinal não bate com o type', () => {
    expect(normalizarTransacao(tx({ amount: 12.5, type: 'DEBIT' }), BANCO).sinalConfere).toBe(false)
  })

  it('usa o valor na moeda da conta em compra internacional', () => {
    const t = normalizarTransacao(tx({ amount: 10, amountInAccountCurrency: 55.3 }), CARTAO)
    expect(t.amountCents).toBe(-5530)
  })

  it('traz os metadados de parcela e fatura', () => {
    const t = normalizarTransacao(
      tx({ creditCardMetadata: { installmentNumber: 2, totalInstallments: 10, billId: 'b1' } }),
      CARTAO,
    )
    expect(t).toMatchObject({ installmentNumber: 2, totalInstallments: 10, billId: 'b1' })
  })
})

describe('perfilConta e unidade', () => {
  it('conta horas, pendentes, parcelas e dias que mudam com o fuso', () => {
    const txs = [
      tx({ id: 'a' }),
      tx({ id: 'b', date: '2026-11-11T03:00:00.000Z', status: 'PENDING' }),
      tx({ id: 'c', date: '2026-11-12T15:30:00.000Z', amount: 1.005 }),
    ].map((t) => normalizarTransacao(t, BANCO))
    expect(perfilConta(txs)).toMatchObject({
      n: 3,
      postadas: 2,
      pendentes: 1,
      valoresRecusados: 1,
      horas: { '00h': 1, '03h': 1, outras: 1 },
      recorteDifereBelem: 1,
      unidade: 'indefinida',
    })
  })

  it('sem nenhum centavo numa amostra grande, desconfia de centavos inteiros', () => {
    expect(unidadeProvavel(30, 0)).toBe('centavos?')
    expect(unidadeProvavel(30, 4)).toBe('reais')
    expect(unidadeProvavel(10, 0)).toBe('indefinida')
  })
})

/** Extrato e Pluggy inventados: um lançamento por dia, valores distintos. */
function cenario(/** @type {number} */ n) {
  const ofx = []
  const pluggy = []
  for (let i = 0; i < n; i += 1) {
    const mes = String(8 + Math.floor(i / 31)).padStart(2, '0')
    const dia = `2026-${mes}-${String((i % 28) + 1).padStart(2, '0')}`
    const centavos = -(1000 + i * 7)
    ofx.push({ occurredOn: dia, amountCents: centavos })
    pluggy.push(
      normalizarTransacao(
        tx({ id: `p${i}`, date: `${dia}T00:00:00.000Z`, amount: centavos / 100 }),
        BANCO,
      ),
    )
  }
  return { ofx, pluggy }
}

/** Histórico da Pluggy em julho (antes do OFX), para o controle de +30 dias alcançar o extrato. */
function historico(/** @type {number} */ centavos = 0) {
  return Array.from({ length: 31 }, (_, i) => {
    const dia = `2026-07-${String(i + 1).padStart(2, '0')}`
    const valor = centavos === 0 ? -(500_000 + i * 13) : centavos
    return normalizarTransacao(
      tx({ id: `h${i}`, date: `${dia}T03:00:00.000Z`, amount: valor / 100 }),
      BANCO,
    )
  })
}

describe('casarComOfx', () => {
  it('tudo casa: passa nos critérios da porta', () => {
    const { ofx, pluggy } = cenario(120)
    const r = casarComOfx(ofx, [...historico(), ...pluggy], null)
    expect(r).toMatchObject({ nOfx: 120, casadosOfx: 120, sobra: 0 })
    expect(r?.vereditos).toEqual({
      amostra: 'passou',
      casamento: 'passou',
      sobra: 'passou',
      controle: 'passou',
    })
  })

  it('corta o fim no dia antes da última atualização da Pluggy', () => {
    const { ofx, pluggy } = cenario(40)
    const r = casarComOfx(ofx, pluggy, '2026-08-10')
    expect(r?.fim).toBe('2026-08-10')
    expect(r?.nOfx).toBe(ofx.filter((l) => l.occurredOn <= '2026-08-10').length)
  })

  it('amostra pequena falha mesmo casando tudo', () => {
    const { ofx, pluggy } = cenario(20)
    expect(casarComOfx(ofx, pluggy, null)?.vereditos.amostra).toBe('falhou')
  })

  it('ignora PENDING e mostra quantos ficaram de fora', () => {
    const { ofx, pluggy } = cenario(5)
    pluggy[0] = { ...pluggy[0], status: 'PENDING' }
    const r = casarComOfx(ofx, pluggy, null)
    expect(r).toMatchObject({ casadosOfx: 4, pendentesNoPeriodo: 1 })
  })

  it('diagnostica sinal invertido e valor em centavos', () => {
    const { ofx, pluggy } = cenario(4)
    pluggy[0] = { ...pluggy[0], amountCents: -(pluggy[0]?.amountCents ?? 0) }
    pluggy[1] = { ...pluggy[1], amountCents: (pluggy[1]?.amountCents ?? 0) * 100 }
    const r = casarComOfx(ofx, pluggy, null)
    expect(r?.casadosOfx).toBe(2)
    expect(r?.diagnostico).toMatchObject({ comSinalInvertido: 1, comValorDividido: 1 })
    expect(r?.vereditos.casamento).toBe('falhou')
  })

  it('o controle com +30 dias pega casamento por acaso (valores repetidos)', () => {
    const ofx = []
    const pluggy = []
    for (let d = 1; d <= 28; d += 1) {
      for (const mes of ['08', '09', '10', '11']) {
        const dia = `2026-${mes}-${String(d).padStart(2, '0')}`
        ofx.push({ occurredOn: dia, amountCents: -500 })
        pluggy.push(
          normalizarTransacao(
            tx({ id: `${mes}${d}`, date: `${dia}T03:00:00.000Z`, amount: -5 }),
            BANCO,
          ),
        )
      }
    }
    const r = casarComOfx(ofx, [...historico(-500), ...pluggy], null)
    expect(r?.vereditos.casamento).toBe('passou')
    expect(r?.vereditos.controle).toBe('falhou')
  })

  it('sem histórico antes do OFX, o controle fica "não testado" (não passa de graça)', () => {
    const { ofx, pluggy } = cenario(120)
    const r = casarComOfx(ofx, pluggy, null)
    expect(r?.coberturaControle).toBeLessThan(0.8)
    expect(r?.vereditos.controle).toBe('não testado')
  })

  it('mais de 1% de linhas ilegíveis no OFX: o casamento fica "não testado"', () => {
    const { ofx, pluggy } = cenario(120)
    expect(casarComOfx(ofx, pluggy, null, 1)?.vereditos.casamento).toBe('passou')
    expect(casarComOfx(ofx, pluggy, null, 5)?.vereditos.casamento).toBe('não testado')
  })

  it('OFX vazio não tem o que medir', () => {
    expect(casarComOfx([], [], null)).toBeNull()
  })
})

const FATURAS = [
  {
    id: 'b-out',
    dueDate: '2026-10-15T00:00:00',
    billClosingDate: '2026-10-05T00:00:00',
    totalAmount: 100,
    financeCharges: [],
  },
  {
    id: 'b-nov',
    dueDate: '2026-11-15T00:00:00',
    billClosingDate: '2026-11-05T00:00:00',
    totalAmount: 130.5,
    financeCharges: [
      { type: 'IOF', amount: 0.5 },
      { type: 'LATE_PAYMENT_INTEREST', amount: 10 },
    ],
  },
  {
    id: 'b-dez',
    dueDate: '2026-12-15T00:00:00',
    billClosingDate: '2026-12-05T00:00:00',
    totalAmount: 0,
    financeCharges: [],
  },
]

function cartao(/** @type {Partial<import('./medidas.mjs').TransacaoPluggy>[]} */ lista) {
  return lista.map((t, i) => normalizarTransacao(tx({ id: `c${i}`, type: 'DEBIT', ...t }), CARTAO))
}

describe('conferirFaturas', () => {
  const txs = cartao([
    { date: '2026-10-20T00:00:00.000Z', amount: 120, creditCardMetadata: { billId: 'b-nov' } },
    { date: '2026-10-21T00:00:00.000Z', amount: 0.5, creditCardMetadata: { billId: 'b-nov' } },
    { date: '2026-10-22T00:00:00.000Z', amount: 10, creditCardMetadata: { billId: 'b-nov' } },
    {
      date: '2026-10-25T00:00:00.000Z',
      amount: -100,
      type: 'CREDIT',
      creditCardMetadata: { billId: 'b-nov' },
    },
  ])

  it('soma pelo billId e mostra a diferença com e sem os créditos', () => {
    const nov = conferirFaturas(FATURAS, txs, '2026-12-12').find((f) => f.mes === '2026-11')
    expect(nov).toMatchObject({
      fechada: true,
      nPeloBillId: 4,
      diferenca: 10000,
      diferencaSemCreditos: 0,
      temEncargo: true,
    })
  })

  it('confere que cada encargo chegou como transação, sem somar de novo', () => {
    const nov = conferirFaturas(FATURAS, txs, '2026-12-12').find((f) => f.mes === '2026-11')
    expect(nov?.encargos).toEqual({
      IOF: { n: 1, comoTransacao: 1 },
      LATE_PAYMENT_INTEREST: { n: 1, comoTransacao: 1 },
    })
  })

  it('confere também pelo período (fechamento anterior, fechamento]', () => {
    const nov = conferirFaturas(FATURAS, txs, '2026-12-12').find((f) => f.mes === '2026-11')
    expect(nov?.diferencaPeloPeriodo).toBe(10000)
  })

  it('fatura sem billId nas transações fica sem diferença, e a aberta fica aberta', () => {
    const r = conferirFaturas(FATURAS, [], '2026-12-01')
    expect(r.find((f) => f.mes === '2026-10')?.diferenca).toBeNull()
    expect(r.find((f) => f.mes === '2026-12')?.fechada).toBe(false)
  })
})

describe('conferirParcelas', () => {
  const txs = cartao([
    {
      date: '2026-10-03T00:00:00.000Z',
      amount: 50,
      creditCardMetadata: { installmentNumber: 1, totalInstallments: 3, billId: 'b-out' },
    },
    {
      date: '2026-10-20T00:00:00.000Z',
      amount: 50,
      creditCardMetadata: { installmentNumber: 2, totalInstallments: 3, billId: 'b-out' },
    },
    { date: '2026-10-21T00:00:00.000Z', amount: 9, creditCardMetadata: { installmentNumber: 1 } },
  ])

  it('mede se a fatura do app (statementOf) é a mesma do billId', () => {
    expect(conferirParcelas(txs, FATURAS, { closingDay: 5, dueDay: 15 })).toEqual({
      n: 3,
      comTotal: 2,
      comBillId: 2,
      comparaveis: 2,
      concordam: 1,
    })
  })

  it('sem ciclo, só conta', () => {
    expect(conferirParcelas(txs, FATURAS, null).concordam).toBeNull()
  })
})

describe('compararDatasCartao', () => {
  it('mostra a diferença em dias entre o banco e o app', () => {
    const [out] = compararDatasCartao(FATURAS, { closingDay: 6, dueDay: 15 })
    expect(out).toMatchObject({
      mes: '2026-10',
      fechamentoBanco: '2026-10-05',
      fechamentoApp: '2026-10-06',
      difFechamento: -1,
      difVencimento: 0,
    })
  })

  it('sem billClosingDate, o fechamento fica "não disponível"', () => {
    const [f] = compararDatasCartao([{ ...FATURAS[0], billClosingDate: null }], {
      closingDay: 5,
      dueDay: 15,
    })
    expect(f?.fechamentoBanco).toBeNull()
    expect(f?.difFechamento).toBeNull()
  })
})

describe('retrato', () => {
  it('guarda só o mínimo: sem descrição nem nome de conta', () => {
    const t = normalizarTransacao(tx({ description: 'PADARIA INVENTADA' }), BANCO)
    const r = retrato([{ itemId: 'item-1', banco: 'Banco X', lastUpdatedAt: null }], [t], 'agora')
    expect(JSON.stringify(r)).not.toContain('PADARIA')
    expect(Object.keys(r.transacoes[0] ?? {}).sort()).toEqual(
      [
        'accountId',
        'amountCents',
        'billId',
        'createdAt',
        'date',
        'id',
        'installmentNumber',
        'itemId',
        'status',
        'totalInstallments',
        'updatedAt',
      ].sort(),
    )
  })
})

describe('compararRetratos', () => {
  const itemA = { itemId: 'item-1', banco: 'Banco X', lastUpdatedAt: '2026-12-10T05:00:00.000Z' }
  const itemB = { ...itemA, lastUpdatedAt: '2026-12-11T05:00:00.000Z' }
  const DIA1 = '2026-12-10T12:00:00.000Z'
  const DIA2 = '2026-12-11T13:00:00.000Z'
  /** @param {string} id @param {string} date @param {string} status @param {number} cents */
  const t = (id, date, status, cents, createdAt = 'c1') => ({
    id,
    itemId: 'item-1',
    accountId: 'acc',
    date,
    amountCents: cents,
    status,
    createdAt,
    updatedAt: 'u',
    billId: null,
    installmentNumber: null,
    totalInstallments: null,
  })

  it('ids estáveis, PENDING vira POSTED com o mesmo id', () => {
    const a = {
      versao: 1,
      geradoEm: DIA1,
      itens: [itemA],
      transacoes: [t('1', '2026-12-01', 'POSTED', -100), t('2', '2026-12-09', 'PENDING', -900)],
    }
    const b = {
      versao: 1,
      geradoEm: DIA2,
      itens: [itemB],
      transacoes: [
        t('1', '2026-12-01', 'POSTED', -100),
        t('2', '2026-12-09', 'POSTED', -850),
        t('3', '2026-12-10', 'POSTED', -10),
      ],
    }
    const [r] = compararRetratos(a, b)
    expect(r).toMatchObject({
      atualizou: true,
      presentes: 1,
      nNaJanela: 1,
      pendentes: { n: 1, viraramPostadas: 1, mudaramValor: 1, sumiram: 0 },
      mudaramStatus: 1,
      createdAtMudou: 0,
    })
    expect(r?.vereditos).toEqual({ atualizou: 'passou', ids: 'passou', pendentes: 'passou' })
  })

  it('separa "trocou de id" de "apagado"', () => {
    const a = {
      versao: 1,
      geradoEm: DIA1,
      itens: [itemA],
      transacoes: [t('1', '2026-12-01', 'POSTED', -100), t('2', '2026-12-02', 'POSTED', -200)],
    }
    const b = {
      versao: 1,
      geradoEm: DIA2,
      itens: [itemB],
      transacoes: [t('9', '2026-12-01', 'POSTED', -100), t('8', '2026-12-05', 'POSTED', -5)],
    }
    const [r] = compararRetratos(a, b)
    expect(r).toMatchObject({ presentes: 0, sumidos: 2, trocaramDeId: 1 })
    expect(r?.vereditos.ids).toBe('falhou')
  })

  it('sem atualização da Pluggy entre as rodadas, nada é testado', () => {
    const a = {
      versao: 1,
      geradoEm: DIA1,
      itens: [itemA],
      transacoes: [t('1', '2026-12-01', 'POSTED', -100), t('2', '2026-12-02', 'PENDING', -1)],
    }
    const [r] = compararRetratos(a, { ...a, geradoEm: DIA2 })
    expect(r?.vereditos).toEqual({
      atualizou: 'não testado',
      ids: 'não testado',
      pendentes: 'não testado',
    })
  })
  it('menos de 24 h entre as rodadas: "não testado", mesmo com lastUpdatedAt diferente', () => {
    const a = {
      versao: 1,
      geradoEm: DIA1,
      itens: [itemA],
      transacoes: [t('1', '2026-12-01', 'POSTED', -100)],
    }
    const b = { ...a, geradoEm: '2026-12-10T14:00:00.000Z', itens: [itemB] }
    const [r] = compararRetratos(a, b)
    expect(r).toMatchObject({ lastUpdatedMudou: true, intervaloOk: false, atualizou: false })
    expect(r?.vereditos.ids).toBe('não testado')
  })

  it('usa a interseção dos períodos consultados: o que saiu da janela de B não conta', () => {
    const a = {
      versao: 1,
      geradoEm: DIA1,
      periodo: { de: '2026-09-11', ate: '2026-12-10' },
      itens: [itemA],
      transacoes: [t('velho', '2026-09-11', 'PENDING', -1), t('1', '2026-12-01', 'POSTED', -100)],
    }
    const b = {
      versao: 1,
      geradoEm: DIA2,
      periodo: { de: '2026-09-12', ate: '2026-12-11' },
      itens: [itemB],
      transacoes: [t('1', '2026-12-01', 'POSTED', -100)],
    }
    const [r] = compararRetratos(a, b)
    expect(r?.janela).toEqual({ de: '2026-09-12', ate: '2026-12-10' })
    expect(r?.pendentes.sumiram).toBe(0)
    expect(r?.vereditos.ids).toBe('passou')
  })
})
