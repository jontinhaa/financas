import { describe, expect, it, vi } from 'vitest'
import { criarCliente, ErroPluggy, segundosDeEspera } from './pluggy-api.mjs'

/**
 * fetch falso: cada rota responde com a próxima resposta da fila.
 * @param {Record<string, (Response | (() => Response))[]>} rotas
 */
function fetchFalso(rotas) {
  /** @type {{ url: string, init: RequestInit | undefined }[]} */
  const chamadas = []
  const fn = vi.fn(async (/** @type {string} */ url, /** @type {RequestInit} */ init) => {
    chamadas.push({ url, init })
    const caminho = url.replace('https://api.pluggy.ai', '')
    const chave = Object.keys(rotas).find((r) => caminho.startsWith(r))
    const fila = chave === undefined ? undefined : rotas[chave]
    const proxima = fila?.shift()
    if (!proxima) return new Response('{}', { status: 404 })
    return typeof proxima === 'function' ? proxima() : proxima
  })
  return { fn, chamadas }
}

const json = (/** @type {unknown} */ corpo, status = 200, headers = {}) =>
  new Response(JSON.stringify(corpo), { status, headers })

const auth = () => ({ '/auth': [json({ apiKey: 'chave-de-teste' })] })

describe('criarCliente', () => {
  it('autentica uma vez só e manda a apiKey no X-API-KEY', async () => {
    const { fn, chamadas } = fetchFalso({
      ...auth(),
      '/items/': [json({ id: 'i1' }), json({ id: 'i2' })],
    })
    const c = criarCliente({ clientId: 'id', clientSecret: 'seg', fetch: fn })
    await c.item('i1')
    await c.item('i2')
    expect(chamadas.filter((x) => x.url.endsWith('/auth'))).toHaveLength(1)
    const headers = /** @type {Record<string, string>} */ (chamadas[1]?.init?.headers)
    expect(headers['X-API-KEY']).toBe('chave-de-teste')
    expect(JSON.parse(String(chamadas[0]?.init?.body))).toEqual({
      clientId: 'id',
      clientSecret: 'seg',
    })
  })

  it('segue o cursor da v2 até o next vir nulo', async () => {
    const { fn, chamadas } = fetchFalso({
      ...auth(),
      '/v2/transactions': [
        json({ results: [{ id: 'a' }, { id: 'b' }], next: '?accountId=c1&after=xyz' }),
        json({ results: [{ id: 'c' }], next: null }),
      ],
    })
    const c = criarCliente({ clientId: 'id', clientSecret: 'seg', fetch: fn })
    const txs = await c.transacoes('c1', { dateFrom: '2026-09-01', dateTo: '2026-12-12' })
    expect(txs.map((t) => t.id)).toEqual(['a', 'b', 'c'])
    expect(chamadas[1]?.url).toContain(
      '/v2/transactions?accountId=c1&dateFrom=2026-09-01&dateTo=2026-12-12',
    )
    expect(chamadas[2]?.url).toBe('https://api.pluggy.ai/v2/transactions?accountId=c1&after=xyz')
  })

  it('recusa um cursor que não seja query string', async () => {
    const { fn } = fetchFalso({
      ...auth(),
      '/v2/transactions': [json({ results: [], next: 'https://outro.host/roubo' })],
    })
    const c = criarCliente({ clientId: 'id', clientSecret: 'seg', fetch: fn })
    await expect(
      c.transacoes('c1', { dateFrom: '2026-01-01', dateTo: '2026-01-31' }),
    ).rejects.toThrow(/cursor/)
  })

  it('pagina contas e faturas pelo totalPages', async () => {
    const { fn, chamadas } = fetchFalso({
      ...auth(),
      '/accounts': [
        json({ page: 1, totalPages: 2, results: [{ id: 'x' }] }),
        json({ page: 2, totalPages: 2, results: [{ id: 'y' }] }),
      ],
    })
    const c = criarCliente({ clientId: 'id', clientSecret: 'seg', fetch: fn })
    expect((await c.contas('item 1')).map((a) => a.id)).toEqual(['x', 'y'])
    expect(chamadas[1]?.url).toContain('/accounts?itemId=item%201&page=1')
    expect(chamadas[2]?.url).toContain('&page=2')
  })

  it('espera o RateLimit-Reset no 429 e tenta de novo', async () => {
    const esperar = vi.fn(() => Promise.resolve())
    const { fn } = fetchFalso({
      ...auth(),
      '/items/': [json({ code: 429 }, 429, { 'RateLimit-Reset': '7' }), json({ id: 'ok' })],
    })
    const c = criarCliente({ clientId: 'id', clientSecret: 'seg', fetch: fn, esperar })
    expect(await c.item('i1')).toEqual({ id: 'ok' })
    expect(esperar).toHaveBeenCalledWith(7000)
  })

  it('erro mostra status e código, nunca o corpo nem a chave', async () => {
    const { fn } = fetchFalso({
      '/auth': [
        json(
          { codeDescription: 'CLIENT_SECRET_EXPIRED', message: 'segredo-que-nao-pode-aparecer' },
          401,
        ),
      ],
    })
    const c = criarCliente({ clientId: 'id', clientSecret: 'seg', fetch: fn })
    const erro = await c.item('i1').catch((e) => e)
    expect(erro).toBeInstanceOf(ErroPluggy)
    expect(erro.message).toBe('Pluggy respondeu 401 (CLIENT_SECRET_EXPIRED) em /auth.')
    expect(erro.message).not.toContain('segredo')
    expect(erro.codigo).toBe('CLIENT_SECRET_EXPIRED')
  })

  it('texto livre no código de erro é descartado', async () => {
    const { fn } = fetchFalso({
      ...auth(),
      '/items/': [json({ code: 'conta 123 do fulano' }, 500)],
    })
    const c = criarCliente({ clientId: 'id', clientSecret: 'seg', fetch: fn })
    await expect(c.item('i1')).rejects.toThrow('Pluggy respondeu 500 em /items/<id>.')
  })

  it('falha de rede vira ErroPluggy sem detalhes', async () => {
    const fn = vi.fn(async () => {
      throw new TypeError('fetch failed')
    })
    const c = criarCliente({ clientId: 'id', clientSecret: 'seg', fetch: fn })
    await expect(c.item('i1')).rejects.toThrow('Pluggy: falha de rede em /auth.')
  })

  it('nunca segue redirecionamento (a chave iria junto)', async () => {
    const { fn, chamadas } = fetchFalso({ ...auth(), '/items/': [json({ id: 'i1' })] })
    const c = criarCliente({ clientId: 'id', clientSecret: 'seg', fetch: fn })
    await c.item('i1')
    expect(chamadas.every((x) => x.init?.redirect === 'error')).toBe(true)
  })

  it('autentica de novo uma vez num 401 no meio da coleta', async () => {
    const { fn, chamadas } = fetchFalso({
      '/auth': [json({ apiKey: 'velha' }), json({ apiKey: 'nova' })],
      '/items/': [json({}, 401), json({ id: 'ok' })],
    })
    const c = criarCliente({ clientId: 'id', clientSecret: 'seg', fetch: fn })
    expect(await c.item('i1')).toEqual({ id: 'ok' })
    const ultima = /** @type {Record<string, string>} */ (chamadas.at(-1)?.init?.headers)
    expect(ultima['X-API-KEY']).toBe('nova')
  })

  it('JSON inválido vira ErroPluggy, sem trecho do corpo', async () => {
    const { fn } = fetchFalso({
      ...auth(),
      '/items/': [new Response('<html>conta 999 do fulano', { status: 200 })],
    })
    const c = criarCliente({ clientId: 'id', clientSecret: 'seg', fetch: fn })
    const erro = await c.item('i1').catch((e) => e)
    expect(erro).toBeInstanceOf(ErroPluggy)
    expect(erro.message).toBe('Pluggy: resposta inválida em /items/<id>.')
  })
})

describe('segundosDeEspera', () => {
  it('prefere RateLimit-Reset, depois Retry-After, depois 60', () => {
    expect(segundosDeEspera(new Headers({ 'RateLimit-Reset': '5', 'Retry-After': '60' }))).toBe(5)
    expect(segundosDeEspera(new Headers({ 'Retry-After': '30' }))).toBe(30)
    expect(segundosDeEspera(new Headers({ 'RateLimit-Reset': 'lixo' }))).toBe(60)
    expect(segundosDeEspera(new Headers())).toBe(60)
  })
})
