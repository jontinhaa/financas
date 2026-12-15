// @ts-check
// Prova de conceito do MeuPluggy: responde, com números, à porta de decisão
// da fatia 12 (docs/roadmap.md). Passo a passo em docs/open-finance-poc.md.
//
//   pnpm poc:pluggy                          relatório agregado (últimos 90 dias)
//   pnpm poc:pluggy --salvar                 + retrato em dados-reais/pluggy/
//   pnpm poc:pluggy --ofx arq.ofx --conta 2  compara com um extrato
//   pnpm poc:pluggy --conta 3 --fechamento 5 --vencimento 12
//   pnpm poc:pluggy comparar A.json B.json   estabilidade dos ids (sem internet)
//   pnpm poc:pluggy --detalhe                linha a linha (só num terminal)
//
// A saída padrão é só agregada (contagens, porcentagens e diferenças): é o que
// pode ser colado na conversa. Linha a linha, só com --detalhe, que se recusa
// a rodar quando a saída não é um terminal.
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import {
  detectCharset,
  looksLikeOfx,
  parseOfx,
  stripBom,
} from '../../packages/core/src/import/index.ts'
import { addDays, isLocalDate, toLocalDate } from '../../packages/core/src/time.ts'
import {
  casarComOfx,
  compararDatasCartao,
  compararRetratos,
  conferirFaturas,
  conferirParcelas,
  normalizarTransacao,
  perfilConta,
  razao,
  retrato,
} from './medidas.mjs'
import { criarCliente, ErroPluggy } from './pluggy-api.mjs'

const DIAS_PADRAO = 90
const GUIA = 'docs/open-finance-poc.md'
const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')

/**
 * @typedef {{
 *   env: Record<string, string | undefined>,
 *   fetch?: typeof globalThis.fetch,
 *   escrever: (texto: string) => void,
 *   erro: (texto: string) => void,
 *   isTTY: boolean,
 *   agora: Date,
 *   raiz?: string,
 *   lerArquivo?: (caminho: string) => Uint8Array,
 *   gravarArquivo?: (caminho: string, texto: string) => void,
 *   esperar?: (ms: number) => Promise<void>,
 *   estaIgnorado?: (caminho: string) => boolean,
 * }} Dependencias
 */

/** @param {Record<string, string | undefined>} env */
export function lerConfig(env) {
  const faltando = ['PLUGGY_CLIENT_ID', 'PLUGGY_CLIENT_SECRET', 'PLUGGY_ITEM_IDS'].filter(
    (nome) => (env[nome] ?? '').trim() === '',
  )
  if (faltando.length > 0) return { ok: /** @type {const} */ (false), faltando }
  const itemIds = [
    ...new Set(
      (env.PLUGGY_ITEM_IDS ?? '')
        .split(',')
        .map((s) => s.trim())
        .filter((s) => s !== ''),
    ),
  ]
  return {
    ok: /** @type {const} */ (true),
    clientId: (env.PLUGGY_CLIENT_ID ?? '').trim(),
    clientSecret: (env.PLUGGY_CLIENT_SECRET ?? '').trim(),
    itemIds,
  }
}

/** @param {string[]} argv */
export function lerOpcoes(argv) {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      salvar: { type: 'boolean', default: false },
      detalhe: { type: 'boolean', default: false },
      ofx: { type: 'string' },
      conta: { type: 'string' },
      desde: { type: 'string' },
      fechamento: { type: 'string' },
      vencimento: { type: 'string' },
    },
  })
  const conta = values.conta === undefined ? null : Number(values.conta)
  if (conta !== null && !(Number.isInteger(conta) && conta >= 1)) {
    throw new Error('--conta precisa ser o número da conta no relatório (1, 2, 3...).')
  }
  if (values.desde !== undefined && !isLocalDate(values.desde)) {
    throw new Error('--desde precisa ser uma data AAAA-MM-DD.')
  }
  if (values.ofx !== undefined && conta === null) {
    throw new Error('--ofx precisa de --conta: compare um extrato com uma conta só.')
  }
  const fechamento = values.fechamento === undefined ? null : Number(values.fechamento)
  const vencimento = values.vencimento === undefined ? null : Number(values.vencimento)
  if ((fechamento === null) !== (vencimento === null)) {
    throw new Error('Use --fechamento e --vencimento juntos.')
  }
  const ciclo =
    fechamento === null || vencimento === null
      ? null
      : { closingDay: fechamento, dueDay: vencimento }
  if (ciclo !== null) {
    const dia = (/** @type {number} */ d) => Number.isInteger(d) && d >= 1 && d <= 31
    if (!dia(ciclo.closingDay) || !dia(ciclo.dueDay) || ciclo.closingDay === ciclo.dueDay) {
      throw new Error('--fechamento e --vencimento são dias de 1 a 31, diferentes entre si.')
    }
    if (conta === null) throw new Error('--fechamento e --vencimento precisam de --conta.')
  }
  if (positionals[0] === 'comparar') {
    if (positionals.length !== 3) {
      throw new Error('Uso: pnpm poc:pluggy comparar <retrato-antigo.json> <retrato-novo.json>')
    }
    return { comando: /** @type {const} */ ('comparar'), arquivos: positionals.slice(1) }
  }
  if (positionals.length > 0) throw new Error(`Comando desconhecido: ${positionals[0]}`)
  return {
    comando: /** @type {const} */ ('coletar'),
    salvar: values.salvar,
    detalhe: values.detalhe,
    ofx: values.ofx ?? null,
    conta,
    desde: values.desde ?? null,
    ciclo,
  }
}

const porcento = new Intl.NumberFormat('pt-BR', { style: 'percent', maximumFractionDigits: 1 })
const reais = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })

/** @param {number | null} r */
function pct(r) {
  return r === null ? 'n/d' : porcento.format(r)
}

/** Só para diferenças e para o --detalhe: nunca para totais. @param {number | null} centavos */
function brl(centavos) {
  return centavos === null ? 'n/d' : reais.format(centavos / 100)
}

/** @param {string} v */
function marca(v) {
  return v === 'passou' ? '✔ passou' : v === 'falhou' ? '✘ falhou' : '– não testado'
}

/**
 * @param {string[]} argv
 * @param {Dependencias} deps
 * @returns {Promise<number>} código de saída
 */
export async function executar(argv, deps) {
  /** @type {ReturnType<typeof lerOpcoes>} */
  let opcoes
  try {
    opcoes = lerOpcoes(argv)
  } catch (erro) {
    deps.erro(erro instanceof Error ? erro.message : String(erro))
    return 1
  }
  const raiz = deps.raiz ?? RAIZ
  const lerArquivo = deps.lerArquivo ?? ((c) => readFileSync(c))
  const gravarArquivo =
    deps.gravarArquivo ??
    ((c, t) => {
      // Só o dono do arquivo lê (no Windows o modo é ignorado; vale a pasta do usuário).
      mkdirSync(dirname(c), { recursive: true, mode: 0o700 })
      writeFileSync(c, t, { encoding: 'utf8', flag: 'wx', mode: 0o600 })
    })
  const estaIgnorado =
    deps.estaIgnorado ??
    ((c) => {
      try {
        execFileSync('git', ['check-ignore', '-q', c], { cwd: raiz, stdio: 'ignore' })
        return true
      } catch {
        return false
      }
    })

  if (opcoes.comando === 'comparar') {
    return compararArquivos(opcoes.arquivos, lerArquivo, deps)
  }

  // Sem TTY (arquivo, pipe, ferramenta do Claude) ou dentro de uma sessão do
  // Claude Code, o detalhe não roda: ele mostra cada lançamento real.
  if (opcoes.detalhe && (!deps.isTTY || (deps.env.CLAUDECODE ?? '') !== '')) {
    deps.erro(
      '--detalhe mostra cada lançamento e só roda no seu terminal, fora do Claude Code (a saída não pode ir para arquivo, pipe ou para o Claude).',
    )
    return 1
  }
  if (opcoes.salvar && !estaIgnorado(join(raiz, 'dados-reais', 'pluggy', 'x.json'))) {
    deps.erro(
      'dados-reais/ não está no .gitignore: não gravo o retrato fora de uma pasta ignorada pelo git.',
    )
    return 1
  }
  const config = lerConfig(deps.env)
  if (!config.ok) {
    deps.erro(
      `Faltam variáveis no .env: ${config.faltando.join(', ')}. Veja o passo a passo em ${GUIA}.`,
    )
    return 1
  }

  try {
    return await coletar(opcoes, config, { ...deps, raiz, lerArquivo, gravarArquivo })
  } catch (erro) {
    if (erro instanceof ErroPluggy) {
      deps.erro(`${erro.message}${dicaDoErro(erro)}`)
      return 1
    }
    // Sem stack trace: ele traz caminhos da sua máquina e pode ir parar na conversa.
    deps.erro(`Erro inesperado (${codigoDeErro(erro)}). Nada foi gravado no app.`)
    return 1
  }
}

/** @param {unknown} erro */
function codigoDeErro(erro) {
  if (erro && typeof erro === 'object' && 'code' in erro && typeof erro.code === 'string') {
    return erro.code
  }
  return erro instanceof Error ? erro.name : 'desconhecido'
}

/** @param {ErroPluggy} erro */
function dicaDoErro(erro) {
  if (erro.codigo === 'CLIENT_SECRET_EXPIRED') {
    return ' O client secret vence em 180 dias: gere outro em dashboard.pluggy.ai › Aplicações.'
  }
  if (erro.status === 401 || erro.status === 403) {
    return ' Confira PLUGGY_CLIENT_ID e PLUGGY_CLIENT_SECRET no .env.'
  }
  if (erro.status === 404)
    return ' Confira os itemIds em PLUGGY_ITEM_IDS (Demo › Itens Conectados).'
  return ''
}

/**
 * @param {Extract<ReturnType<typeof lerOpcoes>, { comando: 'coletar' }>} opcoes
 * @param {{ clientId: string, clientSecret: string, itemIds: string[] }} config
 * @param {Dependencias & Required<Pick<Dependencias, 'raiz' | 'lerArquivo' | 'gravarArquivo'>>} deps
 */
async function coletar(opcoes, config, deps) {
  const hoje = toLocalDate(deps.agora)
  let desde = opcoes.desde ?? addDays(hoje, -DIAS_PADRAO)

  /** @type {ReturnType<typeof parseOfx> | null} */
  let extrato = null
  if (opcoes.ofx !== null) {
    /** @type {Uint8Array} */
    let bytes
    try {
      bytes = deps.lerArquivo(doUsuario(deps, opcoes.ofx))
    } catch {
      deps.erro(`Não consegui ler o arquivo ${opcoes.ofx}.`)
      return 1
    }
    extrato = lerOfx(bytes)
    if (extrato === null) {
      deps.erro(`O arquivo ${opcoes.ofx} não parece um OFX.`)
      return 1
    }
    // Busca a Pluggy desde 33 dias antes do extrato: 3 de folga para o
    // casamento e 30 para o controle com as datas deslocadas.
    const inicioOfx = extrato.rows.map((r) => r.occurredOn).sort()[0]
    if (inicioOfx !== undefined && addDays(inicioOfx, -33) < desde) desde = addDays(inicioOfx, -33)
  }

  const cliente = criarCliente({
    clientId: config.clientId,
    clientSecret: config.clientSecret,
    ...(deps.fetch ? { fetch: deps.fetch } : {}),
    ...(deps.esperar ? { esperar: deps.esperar } : {}),
  })

  const linhas = [
    `Prova do MeuPluggy · ${hoje} · transações de ${desde} a ${hoje}`,
    'Saída agregada: pode colar na conversa. Nenhuma descrição aparece aqui; as diferenças de fatura podem coincidir com o valor de um lançamento.',
    '',
  ]
  /** @type {{ itemId: string, banco: string, lastUpdatedAt: string | null }[]} */
  const itens = []
  /** @type {import('./medidas.mjs').Transacao[]} */
  const todas = []
  /** @type {{ n: number, banco: string, conta: any, item: any, txs: any[], brutas: any[], faturas: any[] }[]} */
  const contas = []

  let numero = 0
  for (const itemId of config.itemIds) {
    const item = await cliente.item(itemId)
    const banco = String(item?.connector?.name ?? 'banco ?')
    const lastUpdatedAt = typeof item?.lastUpdatedAt === 'string' ? item.lastUpdatedAt : null
    itens.push({ itemId, banco, lastUpdatedAt })
    linhas.push(
      `■ ${banco} (item ${itens.length})`,
      `  status: ${item?.status ?? '?'} / ${item?.executionStatus ?? '?'} · consentimento até: ${diaDe(item?.consentExpiresAt) ?? 'AUSENTE'} · última atualização: ${lastUpdatedAt ?? 'AUSENTE'}`,
    )
    const listaContas = /** @type {any[]} */ (await cliente.contas(itemId)).sort((a, b) =>
      String(a.id).localeCompare(String(b.id)),
    )
    for (const conta of listaContas) {
      numero += 1
      const brutas = await cliente.transacoes(conta.id, { dateFrom: desde, dateTo: hoje })
      const txs = brutas.map((t) => normalizarTransacao(t, { ...conta, itemId }))
      const faturas = conta.type === 'CREDIT' ? await cliente.faturas(conta.id) : []
      todas.push(...txs)
      contas.push({ n: numero, banco, conta, item, txs, brutas, faturas })
      linhas.push(...relatorioConta(numero, conta, txs, faturas, hoje, opcoes))
    }
    linhas.push('')
  }

  if (extrato !== null && opcoes.conta !== null) {
    const alvo = contas.find((c) => c.n === opcoes.conta)
    if (!alvo) {
      deps.erro(`Não existe a conta ${opcoes.conta}. Rode sem --ofx para ver a numeração.`)
      return 1
    }
    linhas.push(...relatorioOfx(alvo, extrato))
  } else if (opcoes.conta !== null && !contas.some((c) => c.n === opcoes.conta)) {
    deps.erro(`Não existe a conta ${opcoes.conta}. Rode sem --conta para ver a numeração.`)
    return 1
  }

  deps.escrever(linhas.join('\n') + '\n')

  if (opcoes.detalhe) deps.escrever(detalhe(contas))

  if (opcoes.salvar) {
    const carimbo = deps.agora.toISOString().slice(0, 19).replaceAll(':', '-')
    const pasta = join(deps.raiz, 'dados-reais', 'pluggy')
    const caminho = join(pasta, `${carimbo}.json`)
    if (!caminho.startsWith(pasta + sep)) throw new Error('caminho do retrato fora de dados-reais/')
    deps.gravarArquivo(
      caminho,
      JSON.stringify(
        retrato(itens, todas, deps.agora.toISOString(), { de: desde, ate: hoje }),
        null,
        1,
      ),
    )
    deps.escrever(`Retrato salvo em dados-reais/pluggy/${carimbo}.json (fora do git).\n`)
  }
  return 0
}

/**
 * Caminho dado pela pessoa: o pnpm roda o script na raiz do repositório, mas
 * guarda a pasta de onde ela chamou em INIT_CWD.
 * @param {Dependencias} deps
 * @param {string} caminho
 */
function doUsuario(deps, caminho) {
  return resolve(deps.env.INIT_CWD ?? process.cwd(), caminho)
}

/** @param {unknown} texto */
function diaDe(texto) {
  return typeof texto === 'string' && texto.length >= 10 ? texto.slice(0, 10) : null
}

/** @param {Uint8Array} bytes */
function lerOfx(bytes) {
  const texto = stripBom(new TextDecoder(detectCharset(bytes)).decode(bytes))
  if (!looksLikeOfx(texto)) return null
  return parseOfx(texto)
}

/**
 * @param {number} n
 * @param {any} conta
 * @param {import('./medidas.mjs').Transacao[]} txs
 * @param {import('./medidas.mjs').FaturaPluggy[]} faturas
 * @param {string} hoje
 * @param {Extract<ReturnType<typeof lerOpcoes>, { comando: 'coletar' }>} opcoes
 */
function relatorioConta(n, conta, txs, faturas, hoje, opcoes) {
  const p = perfilConta(txs)
  const linhas = [
    `  conta ${n} · ${conta.type ?? '?'} / ${conta.subtype ?? '?'}`,
    `    transações: ${p.n} (POSTED ${p.postadas}, PENDING ${p.pendentes}) · valores recusados: ${p.valoresRecusados} · sinal × type divergente: ${p.sinalDivergente}`,
    `    unidade do amount: ${p.unidade} · horas UTC: 00h ${p.horas['00h']}, 03h ${p.horas['03h']}, outras ${p.horas.outras} · dia do texto ≠ dia em Belém: ${p.recorteDifereBelem}`,
  ]
  if (conta.type !== 'CREDIT') return linhas

  const cobertura = razao(p.comBillId, p.n)
  linhas.push(`    billId em ${pct(cobertura)} das transações (${p.comBillId}/${p.n})`)
  const ciclo = opcoes.conta === n ? opcoes.ciclo : null
  const parc = conferirParcelas(txs, faturas, ciclo)
  linhas.push(
    `    parcelas: ${parc.n} (com total ${parc.comTotal}, com billId ${parc.comBillId})` +
      (ciclo === null
        ? ' · fatura do app × billId: use --conta e --fechamento/--vencimento'
        : ` · fatura do app = billId em ${pct(razao(parc.concordam ?? 0, parc.comparaveis))} (${parc.concordam}/${parc.comparaveis})`),
  )

  const conferidas = conferirFaturas(faturas, txs, hoje)
  const comFechamento = conferidas.filter((f) => f.temFechamento).length
  linhas.push(`    faturas: ${conferidas.length} (com billClosingDate: ${comFechamento})`)
  for (const f of conferidas) {
    const encargos = Object.entries(f.encargos)
      .map(([tipo, e]) => `${tipo} ${e.comoTransacao}/${e.n} como transação`)
      .join(', ')
    linhas.push(
      `      ${f.mes} ${f.fechada ? 'fechada' : 'aberta '} · total − soma pelo billId (${f.nPeloBillId} tx): ${brl(f.diferenca)}` +
        ` · sem créditos: ${brl(f.diferencaSemCreditos)} · pelo período: ${brl(f.diferencaPeloPeriodo)}` +
        (encargos ? ` · encargos: ${encargos}` : ' · sem encargos'),
    )
  }
  // Só a soma completa pelo billId decide; "sem créditos" é diagnóstico.
  const fecha = (/** @type {(typeof conferidas)[number]} */ f) => f.fechada && f.diferenca === 0
  const fechadas = conferidas.filter((f) => f.fechada)
  linhas.push(
    `    ► fatura fecha: ${marca(fechadas.length === 0 ? 'não testado' : conferidas.some(fecha) ? 'passou' : 'falhou')}` +
      ` · fatura com encargo que fecha: ${marca(fechadas.some((f) => f.temEncargo) ? (conferidas.some((f) => fecha(f) && f.temEncargo) ? 'passou' : 'falhou') : 'não testado')}`,
  )

  if (ciclo !== null) {
    linhas.push(
      `    datas do cartão (banco × app com fechamento ${ciclo.closingDay}, vencimento ${ciclo.dueDay}):`,
    )
    for (const d of compararDatasCartao(faturas, ciclo)) {
      linhas.push(
        `      ${d.mes}: fechamento ${d.fechamentoBanco ?? 'não disponível'} × ${d.fechamentoApp}` +
          (d.difFechamento === null ? '' : ` (${sinal(d.difFechamento)} dias)`) +
          ` · vencimento ${d.vencimentoBanco} × ${d.vencimentoApp} (${sinal(d.difVencimento)} dias)`,
      )
    }
  }
  return linhas
}

/** @param {number} n */
function sinal(n) {
  return n > 0 ? `+${n}` : String(n)
}

/**
 * @param {{ n: number, banco: string, item: any, txs: import('./medidas.mjs').Transacao[] }} alvo
 * @param {ReturnType<typeof parseOfx>} extrato
 */
function relatorioOfx(alvo, extrato) {
  const ultima = typeof alvo.item?.lastUpdatedAt === 'string' ? alvo.item.lastUpdatedAt : null
  const instante = ultima === null ? Number.NaN : Date.parse(ultima)
  const corte = Number.isNaN(instante) ? null : addDays(toLocalDate(new Date(instante)), -1)
  // Linha de saldo e valor zero são puladas de propósito; o resto é o que o leitor não entendeu.
  const ilegiveis = extrato.skipped.filter(
    (s) => s.reason !== 'balance_line' && s.reason !== 'zero_amount',
  ).length
  const r = casarComOfx(extrato.rows, alvo.txs, corte, ilegiveis)
  if (r === null) {
    return ['■ OFX × Pluggy: o extrato não tem lançamentos no período que a Pluggy já cobre.', '']
  }
  return [
    `■ OFX × Pluggy · conta ${alvo.n} (${alvo.banco}) · ${r.inicio} a ${r.fim} (${r.dias} dias; corte em ${corte ?? 'sem lastUpdatedAt válido'})`,
    `  OFX (${extrato.kind}): ${r.nOfx} linhas, ${extrato.skipped.length} puladas pelo leitor (${ilegiveis} ilegíveis) · Pluggy POSTED no período: ${r.nPluggy} · PENDING no período: ${r.pendentesNoPeriodo}`,
    `  ► amostra ≥ 100 linhas e ≥ 28 dias: ${marca(r.vereditos.amostra)}`,
    `  ► OFX encontrados na Pluggy: ${pct(razao(r.casadosOfx, r.nOfx))} (${r.casadosOfx}/${r.nOfx}) · ${marca(r.vereditos.casamento)} (mínimo 98%; não testado com mais de 1% de linhas ilegíveis)`,
    `    Pluggy encontrados no OFX: ${pct(razao(r.casadosPluggy, r.nPluggy))} (${r.casadosPluggy}/${r.nPluggy})`,
    `  ► sobras do OFX: ${pct(r.sobra)} do volume · ${marca(r.vereditos.sobra)} (máximo 1%)`,
    `  ► controle (datas +30 dias): ${pct(r.taxaControle)} · ${marca(r.vereditos.controle)} (máximo 10%; alcança ${pct(r.coberturaControle)} do OFX, precisa de 80%)`,
    `    sobras que casariam com sinal invertido: ${r.diagnostico.comSinalInvertido} · com janela de 45 dias: ${r.diagnostico.comJanelaLonga} · com valor ÷100: ${r.diagnostico.comValorDividido}`,
    '',
  ]
}

/**
 * A descrição vem de quem pagou ou do estabelecimento: sem caracteres de
 * controle, uma sequência ESC não mexe no terminal nem na área de transferência.
 * @param {string} texto
 */
export function semControle(texto) {
  // eslint-disable-next-line no-control-regex
  return texto.replace(/[\u0000-\u001f\u007f-\u009f]/g, '?')
}

/** @param {{ n: number, txs: import('./medidas.mjs').Transacao[], brutas: any[] }[]} contas */
function detalhe(contas) {
  const linhas = ['', '--- detalhe (não cole isto na conversa) ---']
  for (const c of contas) {
    c.txs.forEach((t, i) => {
      const bruta = c.brutas[i]
      const parcela =
        t.installmentNumber === null ? '' : ` ${t.installmentNumber}/${t.totalInstallments ?? '?'}`
      linhas.push(
        `conta ${c.n} | ${t.date} | ${brl(t.amountCents).padStart(14)} | ${t.status}${parcela} | ${semControle(String(bruta?.description ?? ''))}`,
      )
    })
  }
  return linhas.join('\n') + '\n'
}

/**
 * @param {string[]} arquivos
 * @param {(c: string) => Uint8Array} lerArquivo
 * @param {Dependencias} deps
 */
function compararArquivos(arquivos, lerArquivo, deps) {
  /** @type {import('./medidas.mjs').Retrato[]} */
  const retratos = []
  for (const arquivo of arquivos) {
    try {
      const dado = JSON.parse(new TextDecoder().decode(lerArquivo(doUsuario(deps, arquivo))))
      if (dado?.versao !== 1 || !Array.isArray(dado.itens) || !Array.isArray(dado.transacoes)) {
        throw new Error('formato')
      }
      retratos.push(dado)
    } catch {
      deps.erro(`${arquivo} não é um retrato da prova (gere com pnpm poc:pluggy --salvar).`)
      return 1
    }
  }
  const [a, b] = /** @type {[any, any]} */ (
    retratos.sort((x, y) => String(x.geradoEm).localeCompare(String(y.geradoEm)))
  )
  const horas = Math.round((Date.parse(b.geradoEm) - Date.parse(a.geradoEm)) / 3_600_000)
  const linhas = [
    `Estabilidade dos ids · ${String(a.geradoEm).slice(0, 16)} → ${String(b.geradoEm).slice(0, 16)} (${horas} h)`,
    horas < 24
      ? '  atenção: menos de 24 h entre as rodadas; os critérios ficam "não testado". Rode --salvar de novo amanhã.'
      : '',
  ].filter((l) => l !== '')
  for (const r of compararRetratos(a, b)) {
    linhas.push(
      `■ ${r.banco}`,
      `  ► Pluggy atualizou entre as rodadas (≥ 24 h e lastUpdatedAt diferente): ${marca(r.vereditos.atualizou)}` +
        (r.atualizou
          ? ''
          : r.lastUpdatedMudou
            ? ' · faltou intervalo de 24 h'
            : ' · lastUpdatedAt igual: espere a próxima atualização e rode --salvar de novo'),
      `  ► ids POSTED de A presentes em B: ${pct(razao(r.presentes, r.nNaJanela))} (${r.presentes}/${r.nNaJanela}, janela ${r.janela ? `${r.janela.de} a ${r.janela.ate}` : 'n/d'}) · ${marca(r.vereditos.ids)} (mínimo 99%)`,
      `    sumidos: ${r.sumidos} (trocaram de id: ${r.trocaramDeId}, apagados: ${r.sumidos - r.trocaramDeId})`,
      `  ► PENDING de A: ${r.pendentes.n} · viraram POSTED com o mesmo id: ${r.pendentes.viraramPostadas} · mudaram de valor: ${r.pendentes.mudaramValor} · sumiram: ${r.pendentes.sumiram} · ${marca(r.vereditos.pendentes)}`,
      `    para o ADR: mudaram de status ${r.mudaramStatus}, com createdAt alterado ${r.createdAtMudou}`,
    )
  }
  deps.escrever(linhas.join('\n') + '\n')
  return 0
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const codigo = await executar(process.argv.slice(2), {
    env: process.env,
    escrever: (t) => process.stdout.write(t),
    erro: (t) => process.stderr.write(`${t}\n`),
    isTTY: process.stdout.isTTY === true,
    agora: new Date(),
  })
  process.exitCode = codigo
}
