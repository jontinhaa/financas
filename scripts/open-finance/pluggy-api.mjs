// @ts-check
// Cliente mínimo da API da Pluggy para a prova de conceito (só leitura).
// Referência conferida em 2026-12-12: docs.pluggy.ai/pt/reference.
// Erros mostram só o status HTTP e o código da Pluggy: nunca o corpo inteiro,
// a apiKey ou o client secret.

export const BASE_PLUGGY = 'https://api.pluggy.ai'
const TEMPO_LIMITE_MS = 20_000
const TENTATIVAS_429 = 3
const ESPERA_PADRAO_S = 60
const MAX_PAGINAS = 200

export class ErroPluggy extends Error {
  /**
   * @param {string} mensagem
   * @param {number} status
   * @param {string | null} codigo
   */
  constructor(mensagem, status, codigo) {
    super(mensagem)
    this.name = 'ErroPluggy'
    this.status = status
    this.codigo = codigo
  }
}

/**
 * @param {{
 *   clientId: string,
 *   clientSecret: string,
 *   fetch?: typeof globalThis.fetch,
 *   base?: string,
 *   esperar?: (ms: number) => Promise<void>,
 *   tempoLimiteMs?: number,
 * }} opcoes
 */
export function criarCliente(opcoes) {
  const fetchFn = opcoes.fetch ?? globalThis.fetch
  const base = opcoes.base ?? BASE_PLUGGY
  const esperar = opcoes.esperar ?? ((ms) => new Promise((r) => setTimeout(r, ms)))
  const tempoLimiteMs = opcoes.tempoLimiteMs ?? TEMPO_LIMITE_MS
  /** @type {string | null} */
  let apiKey = null

  /**
   * @param {string} caminho
   * @param {RequestInit} init
   * @returns {Promise<any>}
   */
  async function pedir(caminho, init) {
    const rota = rotaSemIds(caminho)
    for (let tentativa = 1; ; tentativa += 1) {
      /** @type {Response} */
      let resposta
      try {
        resposta = await fetchFn(base + caminho, {
          ...init,
          // Nunca seguir redirecionamento: a apiKey (X-API-KEY) e o secret iriam junto.
          redirect: 'error',
          signal: AbortSignal.timeout(tempoLimiteMs),
        })
      } catch (erro) {
        const motivo =
          erro instanceof Error && erro.name === 'TimeoutError' ? 'tempo esgotado' : 'falha de rede'
        throw new ErroPluggy(`Pluggy: ${motivo} em ${rota}.`, 0, null)
      }
      if (resposta.status === 429 && tentativa < TENTATIVAS_429) {
        await esperar(segundosDeEspera(resposta.headers) * 1000)
        continue
      }
      if (!resposta.ok) {
        const codigo = await codigoDoErro(resposta)
        throw new ErroPluggy(
          `Pluggy respondeu ${resposta.status}${codigo ? ` (${codigo})` : ''} em ${rota}.`,
          resposta.status,
          codigo,
        )
      }
      try {
        return await resposta.json()
      } catch {
        // Sem repassar a mensagem do erro: ela pode trazer um trecho do corpo.
        throw new ErroPluggy(`Pluggy: resposta inválida em ${rota}.`, resposta.status, null)
      }
    }
  }

  async function autenticar() {
    if (apiKey !== null) return apiKey
    const corpo = await pedir('/auth', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ clientId: opcoes.clientId, clientSecret: opcoes.clientSecret }),
    })
    if (typeof corpo?.apiKey !== 'string' || corpo.apiKey === '') {
      throw new ErroPluggy('Pluggy: /auth não devolveu a apiKey.', 200, null)
    }
    apiKey = corpo.apiKey
    return apiKey
  }

  /** @param {string} caminho */
  async function ler(caminho) {
    const chave = await autenticar()
    try {
      return await pedir(caminho, { headers: { 'X-API-KEY': chave } })
    } catch (erro) {
      // A apiKey vale 2 h: num 401 no meio da coleta, autentica de novo uma vez.
      if (!(erro instanceof ErroPluggy) || erro.status !== 401) throw erro
      apiKey = null
      const nova = await autenticar()
      return pedir(caminho, { headers: { 'X-API-KEY': nova } })
    }
  }

  /** Paginação por página (accounts, bills). @param {string} caminho */
  async function lerPaginas(caminho) {
    /** @type {any[]} */
    const todos = []
    for (let pagina = 1; pagina <= MAX_PAGINAS; pagina += 1) {
      const sep = caminho.includes('?') ? '&' : '?'
      const corpo = await ler(`${caminho}${sep}page=${pagina}`)
      todos.push(...(Array.isArray(corpo?.results) ? corpo.results : []))
      const totalPaginas = Number(corpo?.totalPages ?? 1)
      if (!(pagina < totalPaginas)) return todos
    }
    throw new ErroPluggy(
      `Pluggy: mais de ${MAX_PAGINAS} páginas em ${caminho.split('?')[0]}.`,
      0,
      null,
    )
  }

  return {
    /** @param {string} itemId */
    item: (itemId) => ler(`/items/${encodeURIComponent(itemId)}`),

    /** @param {string} itemId */
    contas: (itemId) => lerPaginas(`/accounts?itemId=${encodeURIComponent(itemId)}`),

    /** @param {string} accountId */
    faturas: (accountId) => lerPaginas(`/bills?accountId=${encodeURIComponent(accountId)}`),

    /**
     * Transações v2 (cursor). O endpoint antigo /transactions some em 31/12/2026.
     * @param {string} accountId
     * @param {{ dateFrom: string, dateTo: string }} periodo
     */
    async transacoes(accountId, periodo) {
      const params = new URLSearchParams({
        accountId,
        dateFrom: periodo.dateFrom,
        dateTo: periodo.dateTo,
      })
      /** @type {any[]} */
      const todas = []
      let caminho = `/v2/transactions?${params}`
      for (let pagina = 1; pagina <= MAX_PAGINAS; pagina += 1) {
        const corpo = await ler(caminho)
        todas.push(...(Array.isArray(corpo?.results) ? corpo.results : []))
        const proximo = corpo?.next
        if (typeof proximo !== 'string' || proximo === '') return todas
        // O `next` vem pronto ("?accountId=...&after=..."): só aceitamos query
        // string, para nunca seguir para outro host ou caminho.
        if (!proximo.startsWith('?')) {
          throw new ErroPluggy('Pluggy: cursor `next` em formato inesperado.', 200, null)
        }
        caminho = `/v2/transactions${proximo}`
      }
      throw new ErroPluggy(`Pluggy: mais de ${MAX_PAGINAS} páginas de transações.`, 0, null)
    },
  }
}

/**
 * Rota para mensagens de erro: sem query string e sem o id do item, que você
 * pode colar na conversa.
 * @param {string} caminho
 */
export function rotaSemIds(caminho) {
  return (caminho.split('?')[0] ?? '').replace(/^\/items\/.+$/, '/items/<id>')
}

/** @param {Headers} headers */
export function segundosDeEspera(headers) {
  for (const nome of ['RateLimit-Reset', 'Retry-After']) {
    const valor = Number(headers.get(nome))
    if (Number.isFinite(valor) && valor > 0 && valor <= 300) return valor
  }
  return ESPERA_PADRAO_S
}

/** Só códigos no formato da Pluggy (MAIÚSCULAS_COM_TRAÇO), nunca texto livre. */
async function codigoDoErro(/** @type {Response} */ resposta) {
  try {
    const corpo = await resposta.json()
    for (const campo of [corpo?.codeDescription, corpo?.code]) {
      if (typeof campo === 'string' && /^[A-Z0-9_]{2,64}$/.test(campo)) return campo
    }
  } catch {
    // corpo não é JSON: fica só o status
  }
  return null
}
