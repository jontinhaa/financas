// Ponta a ponta do CLI com a API falsa. Tudo inventado: bancos, ids e valores.
import { describe, expect, it } from 'vitest'
import { executar, lerConfig, lerOpcoes, semControle } from './meupluggy-poc.mjs'

const ENV = {
  PLUGGY_CLIENT_ID: 'id-de-teste',
  PLUGGY_CLIENT_SECRET: 'segredo-de-teste',
  PLUGGY_ITEM_IDS: 'item-1',
}
const AGORA = new Date('2026-12-12T15:00:00.000Z')

const TRANSACOES = [
  {
    id: 't1',
    date: '2026-11-20T00:00:00.000Z',
    description: 'PADARIA INVENTADA',
    amount: 123.45,
    type: 'DEBIT',
    status: 'POSTED',
    creditCardMetadata: { billId: 'b1', installmentNumber: 1, totalInstallments: 2 },
  },
  {
    id: 't2',
    date: '2026-12-10T00:00:00.000Z',
    description: 'POSTO INVENTADO',
    amount: 80,
    type: 'DEBIT',
    status: 'PENDING',
  },
]

/** API falsa da Pluggy: um item, um cartão. */
function apiFalsa() {
  /** @type {string[]} */
  const urls = []
  /** @param {string} url */
  const fetch = async (url) => {
    urls.push(url)
    const caminho = url.replace('https://api.pluggy.ai', '')
    const r = (/** @type {unknown} */ corpo) => new Response(JSON.stringify(corpo))
    if (caminho === '/auth') return r({ apiKey: 'k' })
    if (caminho.startsWith('/items/')) {
      return r({
        id: 'item-1',
        status: 'UPDATED',
        executionStatus: 'SUCCESS',
        consentExpiresAt: '2027-12-01T00:00:00.000Z',
        lastUpdatedAt: '2026-12-12T05:00:00.000Z',
        connector: { name: 'Banco Inventado' },
      })
    }
    if (caminho.startsWith('/accounts')) {
      return r({
        page: 1,
        totalPages: 1,
        results: [
          { id: 'acc-1', type: 'CREDIT', subtype: 'CREDIT_CARD', name: 'CARTAO SECRETO 1234' },
        ],
      })
    }
    if (caminho.startsWith('/v2/transactions')) return r({ results: TRANSACOES, next: null })
    if (caminho.startsWith('/bills')) {
      return r({
        page: 1,
        totalPages: 1,
        results: [
          {
            id: 'b1',
            dueDate: '2026-12-01T00:00:00',
            billClosingDate: '2026-11-24T00:00:00',
            totalAmount: 123.45,
            financeCharges: [],
          },
        ],
      })
    }
    return new Response('{}', { status: 404 })
  }
  return { fetch, urls }
}

function rodar(/** @type {string[]} */ argv, /** @type {Record<string, any>} */ extra = {}) {
  let saida = ''
  let erro = ''
  /** @type {Record<string, string>} */
  const gravados = {}
  const api = apiFalsa()
  const promessa = executar(argv, {
    env: ENV,
    fetch: /** @type {any} */ (api.fetch),
    escrever: (t) => {
      saida += t
    },
    erro: (t) => {
      erro += t
    },
    isTTY: false,
    agora: AGORA,
    raiz: '/repo',
    estaIgnorado: () => true,
    gravarArquivo: (c, t) => {
      gravados[c.replaceAll('\\', '/')] = t
    },
    ...extra,
  })
  return promessa.then((codigo) => ({ codigo, saida, erro, gravados, urls: api.urls }))
}

describe('lerConfig', () => {
  it('lista o que falta', () => {
    expect(lerConfig({ PLUGGY_CLIENT_ID: 'x', PLUGGY_ITEM_IDS: ' ' })).toEqual({
      ok: false,
      faltando: ['PLUGGY_CLIENT_SECRET', 'PLUGGY_ITEM_IDS'],
    })
  })

  it('separa os itemIds por vírgula, sem repetidos nem vazios', () => {
    const c = lerConfig({ ...ENV, PLUGGY_ITEM_IDS: ' a, b ,,a ' })
    expect(c.ok && c.itemIds).toEqual(['a', 'b'])
  })
})

describe('lerOpcoes', () => {
  it('exige --conta junto com --ofx e com o ciclo', () => {
    expect(() => lerOpcoes(['--ofx', 'x.ofx'])).toThrow(/--conta/)
    expect(() => lerOpcoes(['--fechamento', '5', '--vencimento', '12'])).toThrow(/--conta/)
    expect(() => lerOpcoes(['--fechamento', '5', '--conta', '1'])).toThrow(/juntos/)
    expect(() => lerOpcoes(['--fechamento', '5', '--vencimento', '5', '--conta', '1'])).toThrow()
  })

  it('valida conta e data', () => {
    expect(() => lerOpcoes(['--conta', '0'])).toThrow()
    expect(() => lerOpcoes(['--desde', '01/12/2026'])).toThrow(/AAAA-MM-DD/)
  })

  it('comparar precisa de dois arquivos', () => {
    expect(() => lerOpcoes(['comparar', 'a.json'])).toThrow(/Uso/)
    expect(lerOpcoes(['comparar', 'a.json', 'b.json'])).toEqual({
      comando: 'comparar',
      arquivos: ['a.json', 'b.json'],
    })
  })
})

describe('executar', () => {
  it('sem .env, diz quais variáveis faltam e onde está o passo a passo', async () => {
    const r = await rodar([], { env: {} })
    expect(r.codigo).toBe(1)
    expect(r.erro).toContain('PLUGGY_CLIENT_ID')
    expect(r.erro).toContain('docs/open-finance-poc.md')
    expect(r.urls).toHaveLength(0)
  })

  it('--detalhe recusa quando a saída não é um terminal', async () => {
    const r = await rodar(['--detalhe'])
    expect(r.codigo).toBe(1)
    expect(r.erro).toContain('terminal')
    expect(r.urls).toHaveLength(0)
  })

  it('--detalhe recusa dentro do Claude Code, mesmo com terminal', async () => {
    const r = await rodar(['--detalhe'], { isTTY: true, env: { ...ENV, CLAUDECODE: '1' } })
    expect(r.codigo).toBe(1)
    expect(r.urls).toHaveLength(0)
  })

  it('--detalhe no seu terminal mostra as linhas sem caracteres de controle', async () => {
    const r = await rodar(['--detalhe'], { isTTY: true })
    expect(r.codigo).toBe(0)
    expect(r.saida).toContain('PADARIA INVENTADA')
    expect(semControle('A\u001b]52;c;eA==\u0007B')).toBe('A?]52;c;eA==?B')
  })

  it('--salvar recusa se dados-reais/ não estiver ignorado pelo git', async () => {
    const r = await rodar(['--salvar'], { estaIgnorado: () => false })
    expect(r.codigo).toBe(1)
    expect(r.erro).toContain('.gitignore')
    expect(r.urls).toHaveLength(0)
  })

  it('erro inesperado sai sem stack trace', async () => {
    const r = await rodar(['--salvar'], {
      gravarArquivo: () => {
        throw Object.assign(new Error('EEXIST: C:\\Users\\alguem\\x'), { code: 'EEXIST' })
      },
    })
    expect(r.codigo).toBe(1)
    expect(r.erro).toBe('Erro inesperado (EEXIST). Nada foi gravado no app.')
  })

  it('OFX que não abre vira mensagem curta', async () => {
    const r = await rodar(['--ofx', 'nao-existe.ofx', '--conta', '1'], {
      lerArquivo: () => {
        throw new Error('ENOENT')
      },
    })
    expect(r.codigo).toBe(1)
    expect(r.erro).toBe('Não consegui ler o arquivo nao-existe.ofx.')
  })

  it('relatório agregado: sem descrição, nome de conta, valor nem segredo', async () => {
    const r = await rodar([])
    expect(r.codigo).toBe(0)
    expect(r.saida).toContain('Banco Inventado')
    expect(r.saida).toContain('consentimento até: 2027-12-01')
    expect(r.saida).toContain('conta 1 · CREDIT / CREDIT_CARD')
    expect(r.saida).toContain('transações: 2 (POSTED 1, PENDING 1)')
    expect(r.saida).toContain('fatura fecha: ✔ passou')
    for (const proibido of [
      'PADARIA',
      'POSTO',
      'SECRETO',
      '1234',
      '123,45',
      '80,00',
      'segredo',
      'id-de-teste',
    ]) {
      expect(r.saida).not.toContain(proibido)
    }
    expect(
      r.urls.some((u) => u.includes('/v2/transactions?accountId=acc-1&dateFrom=2026-09-13')),
    ).toBe(true)
  })

  it('--salvar grava o retrato só dentro de dados-reais/pluggy', async () => {
    const r = await rodar(['--salvar'])
    const caminhos = Object.keys(r.gravados)
    expect(caminhos).toEqual(['/repo/dados-reais/pluggy/2026-12-12T15-00-00.json'])
    const conteudo = r.gravados[caminhos[0] ?? ''] ?? ''
    expect(conteudo).not.toContain('PADARIA')
    expect(JSON.parse(conteudo).transacoes).toHaveLength(2)
  })

  it('--ofx compara com o extrato e respeita o corte da última atualização', async () => {
    const ofx = [
      'OFXHEADER:100',
      '<OFX><CREDITCARDMSGSRSV1><CCSTMTTRNRS><CCSTMTRS><BANKTRANLIST>',
      '<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20261120<TRNAMT>-123.45<MEMO>PADARIA INVENTADA</STMTTRN>',
      '<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20261212<TRNAMT>-5.00<MEMO>DEPOIS DO CORTE</STMTTRN>',
      '</BANKTRANLIST></CCSTMTRS></CCSTMTTRNRS></CREDITCARDMSGSRSV1></OFX>',
    ].join('\n')
    const r = await rodar(['--ofx', 'extrato.ofx', '--conta', '1'], {
      lerArquivo: () => new TextEncoder().encode(ofx),
    })
    expect(r.codigo).toBe(0)
    expect(r.saida).toContain('2026-11-20 a 2026-12-11')
    expect(r.saida).toContain('OFX encontrados na Pluggy: 100% (1/1)')
    expect(r.saida).toContain('amostra ≥ 100 linhas e ≥ 28 dias: ✘ falhou')
    expect(r.saida).not.toContain('PADARIA')
  })

  it('--conta inexistente avisa', async () => {
    const r = await rodar(['--conta', '9', '--fechamento', '24', '--vencimento', '1'])
    expect(r.codigo).toBe(1)
    expect(r.erro).toContain('conta 9')
  })

  it('com o ciclo, compara as datas do banco com as do app', async () => {
    const r = await rodar(['--conta', '1', '--fechamento', '24', '--vencimento', '1'])
    expect(r.saida).toContain('2026-12: fechamento 2026-11-24 × 2026-11-24 (0 dias)')
    expect(r.saida).toContain('fatura do app = billId em 100% (1/1)')
  })

  it('comparar lê dois retratos, sem internet', async () => {
    const base = {
      versao: 1,
      itens: [{ itemId: 'item-1', banco: 'Banco Inventado', lastUpdatedAt: 'x' }],
      transacoes: [],
    }
    /** @type {Record<string, unknown>} */
    const arquivos = {
      'a.json': { ...base, geradoEm: '2026-12-10T10:00:00.000Z' },
      'b.json': {
        ...base,
        geradoEm: '2026-12-11T12:00:00.000Z',
        itens: [{ ...base.itens[0], lastUpdatedAt: 'y' }],
      },
    }
    const r = await rodar(['comparar', 'b.json', 'a.json'], {
      env: { INIT_CWD: '/' },
      lerArquivo: (/** @type {string} */ c) =>
        new TextEncoder().encode(
          JSON.stringify(arquivos[c.replaceAll('\\', '/').split('/').pop() ?? '']),
        ),
    })
    expect(r.codigo).toBe(0)
    expect(r.saida).toContain('(26 h)')
    expect(r.saida).toContain('lastUpdatedAt diferente): ✔ passou')
    expect(r.urls).toHaveLength(0)
  })

  it('comparar recusa arquivo que não é retrato', async () => {
    const r = await rodar(['comparar', 'a.json', 'b.json'], {
      lerArquivo: () => new TextEncoder().encode('{"oi":1}'),
    })
    expect(r.codigo).toBe(1)
    expect(r.erro).toContain('não é um retrato')
  })
})
