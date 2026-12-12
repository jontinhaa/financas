// @ts-check
// Medidas da prova de conceito do MeuPluggy (porta de decisão da fatia 12,
// docs/roadmap.md). Funções puras: recebem o que a API devolveu e calculam
// contagens e porcentagens. Nada aqui imprime valor de lançamento ou descrição:
// o relatório agregado é o que pode ir para a conversa com o Claude.
import { statementOf, statementPeriod } from '../../packages/core/src/card/cycle.ts'
import { parseOfxAmount } from '../../packages/core/src/import/amount.ts'
import {
  DUPLICATE_WINDOW_DAYS,
  findLikelyManualDuplicates,
} from '../../packages/core/src/import/duplicates.ts'
import { addDays, isLocalDate, toLocalDate } from '../../packages/core/src/time.ts'

/** Porta de decisão (docs/roadmap.md). */
export const PORTA = {
  casamentoMinimo: 0.98,
  idsEstaveisMinimo: 0.99,
  sobraMaxima: 0.01,
  controleMaximo: 0.1,
  amostraMinimaLinhas: 100,
  amostraMinimaDias: 28,
  /** O controle +30 dias só vale se alcançar ao menos 80% das linhas do OFX. */
  coberturaMinimaControle: 0.8,
  /** Rodadas com menos de 24 h podem não ter passado por uma atualização. */
  horasMinimasEntreRodadas: 24,
}

const DIAS_PARCELA_DIAGNOSTICO = 45
const DESLOCAMENTO_CONTROLE = 30

/**
 * @typedef {'passou' | 'falhou' | 'não testado'} Veredito
 *
 * @typedef {{ id: string, type?: string, subtype?: string, itemId?: string }} ContaPluggy
 *
 * @typedef {{
 *   id: string,
 *   date: string,
 *   amount: number,
 *   amountInAccountCurrency?: number | null,
 *   status?: string,
 *   type?: string,
 *   createdAt?: string,
 *   updatedAt?: string,
 *   creditCardMetadata?: {
 *     installmentNumber?: number | null,
 *     totalInstallments?: number | null,
 *     billId?: string | null,
 *   } | null,
 * }} TransacaoPluggy
 *
 * @typedef {{
 *   id: string,
 *   itemId: string,
 *   accountId: string,
 *   date: string,
 *   amountCents: number | null,
 *   status: string,
 *   createdAt: string | null,
 *   updatedAt: string | null,
 *   billId: string | null,
 *   installmentNumber: number | null,
 *   totalInstallments: number | null,
 * }} TransacaoRetrato
 *
 * @typedef {TransacaoRetrato & {
 *   dataBelem: string | null,
 *   horaUtc: number | null,
 *   sinalConfere: boolean,
 * }} Transacao
 *
 * @typedef {{
 *   id: string,
 *   dueDate: string,
 *   billClosingDate?: string | null,
 *   totalAmount: number,
 *   financeCharges?: { type: string, amount: number }[] | null,
 * }} FaturaPluggy
 *
 * @typedef {{ closingDay: number, dueDay: number }} Ciclo
 */

/** Valor da Pluggy (número JSON) em centavos, lido como texto; null = fração de centavo ou lixo. */
export function paraCentavos(/** @type {unknown} */ amount) {
  if (typeof amount !== 'number' || !Number.isFinite(amount)) return null
  return parseOfxAmount(String(amount))
}

/**
 * A data da Pluggy é um instante UTC. `recorte` é o dia escrito no texto;
 * `belem` é o dia civil em Belém. Os dois diferem quando a hora é 00:00Z.
 * @param {string} iso
 */
export function diaLocal(iso) {
  const recorte = typeof iso === 'string' ? iso.slice(0, 10) : ''
  if (!isLocalDate(recorte)) return null
  const instante = new Date(iso)
  if (Number.isNaN(instante.getTime())) return null
  return { recorte, belem: toLocalDate(instante), horaUtc: instante.getUTCHours() }
}

/**
 * Transação da Pluggy no formato do app: centavos com sinal, negativo = saída
 * (como no OFX). No cartão, a Pluggy usa positivo = despesa, então o sinal vira.
 * @param {TransacaoPluggy} tx
 * @param {ContaPluggy} conta
 * @returns {Transacao}
 */
export function normalizarTransacao(tx, conta) {
  const bruto = tx.amountInAccountCurrency ?? tx.amount
  let amountCents = paraCentavos(bruto)
  if (amountCents !== null && amountCents !== 0 && conta.type === 'CREDIT') {
    amountCents = -amountCents
  }
  const dia = diaLocal(tx.date)
  const meta = tx.creditCardMetadata ?? {}
  const sinalConfere =
    amountCents === null || amountCents === 0 || (tx.type !== 'DEBIT' && tx.type !== 'CREDIT')
      ? true
      : (tx.type === 'DEBIT') === amountCents < 0
  return {
    id: tx.id,
    itemId: conta.itemId ?? '',
    accountId: conta.id,
    date: dia?.recorte ?? '',
    amountCents,
    status: tx.status ?? 'DESCONHECIDO',
    createdAt: tx.createdAt ?? null,
    updatedAt: tx.updatedAt ?? null,
    billId: meta.billId ?? null,
    installmentNumber: meta.installmentNumber ?? null,
    totalInstallments: meta.totalInstallments ?? null,
    dataBelem: dia?.belem ?? null,
    horaUtc: dia?.horaUtc ?? null,
    sinalConfere,
  }
}

/** @param {Transacao[]} txs */
export function perfilConta(txs) {
  const horas = { '00h': 0, '03h': 0, outras: 0 }
  let recorteDifereBelem = 0
  let comCasasDecimais = 0
  let valoresValidos = 0
  for (const t of txs) {
    if (t.horaUtc === 0) horas['00h'] += 1
    else if (t.horaUtc === 3) horas['03h'] += 1
    else if (t.horaUtc !== null) horas.outras += 1
    if (t.dataBelem !== null && t.dataBelem !== t.date) recorteDifereBelem += 1
    if (t.amountCents !== null) {
      valoresValidos += 1
      if (t.amountCents % 100 !== 0) comCasasDecimais += 1
    }
  }
  return {
    n: txs.length,
    postadas: txs.filter((t) => t.status === 'POSTED').length,
    pendentes: txs.filter((t) => t.status === 'PENDING').length,
    comParcela: txs.filter((t) => t.installmentNumber !== null && t.totalInstallments !== null)
      .length,
    comBillId: txs.filter((t) => t.billId !== null).length,
    valoresRecusados: txs.length - valoresValidos,
    sinalDivergente: txs.filter((t) => !t.sinalConfere).length,
    horas,
    recorteDifereBelem,
    unidade: unidadeProvavel(valoresValidos, comCasasDecimais),
  }
}

/**
 * Se nenhum valor tem centavos numa amostra razoável, a Pluggy provavelmente
 * mandou centavos inteiros (e não reais). O casamento com o OFX confirma.
 * @param {number} validos
 * @param {number} comCasasDecimais
 * @returns {'reais' | 'centavos?' | 'indefinida'}
 */
export function unidadeProvavel(validos, comCasasDecimais) {
  if (validos < 20) return 'indefinida'
  return comCasasDecimais === 0 ? 'centavos?' : 'reais'
}

function diaNumero(/** @type {string} */ data) {
  const [y = 0, m = 1, d = 1] = data.split('-').map(Number)
  return Date.UTC(y, m - 1, d) / 86_400_000
}

/**
 * Casamento 1-para-1 com janela qualquer (só para diagnóstico; o casamento
 * oficial usa findLikelyManualDuplicates do core, com 3 dias).
 * @param {{ id: string, amountCents: number, occurredOn: string }[]} a
 * @param {{ id: string, amountCents: number, occurredOn: string }[]} b
 * @param {number} janela
 */
function casarComJanela(a, b, janela) {
  /** @type {{ x: string, y: string, d: number }[]} */
  const pares = []
  for (const p of a) {
    for (const q of b) {
      if (p.amountCents !== q.amountCents) continue
      const d = Math.abs(diaNumero(p.occurredOn) - diaNumero(q.occurredOn))
      if (d <= janela) pares.push({ x: p.id, y: q.id, d })
    }
  }
  pares.sort((p, q) => p.d - q.d)
  const usadosA = new Set()
  const usadosB = new Set()
  for (const p of pares) {
    if (usadosA.has(p.x) || usadosB.has(p.y)) continue
    usadosA.add(p.x)
    usadosB.add(p.y)
  }
  return usadosA.size
}

/** @param {number} n @param {number} d */
export function razao(n, d) {
  return d === 0 ? null : n / d
}

/**
 * Compara as linhas de um OFX com as transações de uma conta da Pluggy.
 * Só POSTED entram; o fim do período é cortado em `corte` (a Pluggy atualiza
 * a cada 24 h, então os últimos dias do OFX ainda não chegaram).
 *
 * O controle desloca todas as POSTED da conta +30 dias: para valer, a Pluggy
 * precisa ter histórico de 30 dias antes do OFX (o script busca desde o
 * início do OFX − 33). Sem esse histórico, o controle fica "não testado".
 * @param {{ occurredOn: string, amountCents: number }[]} linhasOfx
 * @param {Transacao[]} txs
 * @param {string | null} corte
 * @param {number} [ilegiveis] linhas do OFX que o leitor não conseguiu ler
 */
export function casarComOfx(linhasOfx, txs, corte, ilegiveis = 0) {
  const datas = linhasOfx.map((l) => l.occurredOn).sort()
  const inicio = datas[0]
  const ultimo = datas.at(-1)
  if (inicio === undefined || ultimo === undefined) return null
  const fim = corte !== null && corte < ultimo ? corte : ultimo
  if (fim < inicio) return null

  const ofx = linhasOfx
    .filter((l) => l.occurredOn >= inicio && l.occurredOn <= fim)
    .map((l, i) => ({
      id: `o${i}`,
      accountId: 'x',
      amountCents: l.amountCents,
      occurredOn: l.occurredOn,
    }))
  const de = addDays(inicio, -DUPLICATE_WINDOW_DAYS)
  const ate = addDays(fim, DUPLICATE_WINDOW_DAYS)
  const postadas = txs.filter(
    (t) => t.status === 'POSTED' && t.amountCents !== null && t.date >= de && t.date <= ate,
  )
  const pluggy = postadas.map((t, i) => ({
    id: `p${i}`,
    accountId: 'x',
    amountCents: /** @type {number} */ (t.amountCents),
    occurredOn: t.date,
  }))
  const noPeriodo = new Set(
    pluggy.filter((p) => p.occurredOn >= inicio && p.occurredOn <= fim).map((p) => p.id),
  )

  const pares = findLikelyManualDuplicates(ofx, pluggy)
  const casadosPluggy = new Set(pares.values())
  const sobrasOfx = ofx.filter((o) => !pares.has(o.id))
  const sobrasPluggy = pluggy.filter((p) => !casadosPluggy.has(p.id))

  const volume = ofx.reduce((s, o) => s + Math.abs(o.amountCents), 0)
  const volumeSobra = sobrasOfx.reduce((s, o) => s + Math.abs(o.amountCents), 0)

  const comSinalInvertido = casarComJanela(
    sobrasOfx,
    sobrasPluggy.map((p) => ({ ...p, amountCents: -p.amountCents })),
    DUPLICATE_WINDOW_DAYS,
  )
  const comJanelaLonga = casarComJanela(sobrasOfx, sobrasPluggy, DIAS_PARCELA_DIAGNOSTICO)
  const comValorDividido = casarComJanela(
    sobrasOfx,
    sobrasPluggy
      .filter((p) => p.amountCents % 100 === 0)
      .map((p) => ({ ...p, amountCents: p.amountCents / 100 })),
    DUPLICATE_WINDOW_DAYS,
  )
  const todasPostadas = txs.filter((t) => t.status === 'POSTED' && t.amountCents !== null)
  const deslocadas = todasPostadas.map((t, i) => ({
    id: `d${i}`,
    accountId: 'x',
    amountCents: /** @type {number} */ (t.amountCents),
    occurredOn: addDays(t.date, DESLOCAMENTO_CONTROLE),
  }))
  // Linhas do OFX que o controle consegue alcançar: as que têm Pluggy de 30
  // dias antes (com a mesma folga de 3 dias do casamento).
  const primeiraDeslocada = deslocadas.map((d) => d.occurredOn).sort()[0]
  const alcancaveis =
    primeiraDeslocada === undefined
      ? 0
      : ofx.filter((o) => o.occurredOn >= addDays(primeiraDeslocada, -DUPLICATE_WINDOW_DAYS)).length
  const coberturaControle = razao(alcancaveis, ofx.length)
  const controle = findLikelyManualDuplicates(ofx, deslocadas).size

  const dias = diaNumero(fim) - diaNumero(inicio) + 1
  const ilegivelDemais = razao(ilegiveis, ofx.length + ilegiveis) ?? 0
  const casamento = ilegivelDemais > PORTA.sobraMaxima ? null : razao(pares.size, ofx.length)
  const sobra = razao(volumeSobra, volume)
  const taxaControle =
    (coberturaControle ?? 0) < PORTA.coberturaMinimaControle ? null : razao(controle, ofx.length)
  const amostraOk = ofx.length >= PORTA.amostraMinimaLinhas && dias >= PORTA.amostraMinimaDias
  return {
    inicio,
    fim,
    dias,
    nOfx: ofx.length,
    nPluggy: noPeriodo.size,
    casadosOfx: pares.size,
    casadosPluggy: [...casadosPluggy].filter((id) => noPeriodo.has(id)).length,
    sobra,
    taxaControle,
    coberturaControle,
    ilegiveis,
    pendentesNoPeriodo: txs.filter(
      (t) => t.status === 'PENDING' && t.date >= inicio && t.date <= fim,
    ).length,
    diagnostico: { comSinalInvertido, comJanelaLonga, comValorDividido },
    vereditos: {
      amostra: /** @type {Veredito} */ (amostraOk ? 'passou' : 'falhou'),
      casamento: veredito(casamento, (x) => x >= PORTA.casamentoMinimo),
      sobra: veredito(sobra, (x) => x <= PORTA.sobraMaxima),
      controle: veredito(taxaControle, (x) => x < PORTA.controleMaximo),
    },
  }
}

/**
 * @param {number | null} valor
 * @param {(x: number) => boolean} criterio
 * @returns {Veredito}
 */
function veredito(valor, criterio) {
  if (valor === null) return 'não testado'
  return criterio(valor) ? 'passou' : 'falhou'
}

const ENCARGOS_REAIS = new Set([
  'IOF',
  'LATE_PAYMENT_FEE',
  'LATE_PAYMENT_INTEREST',
  'LATE_PAYMENT_REMUNERATIVE_INTEREST',
])

/**
 * Para cada fatura fechada: o total do banco bate com a soma das transações?
 * A soma é pelo billId; o período (fechamento anterior, fechamento] só confere.
 * Os encargos (financeCharges) nunca entram na soma: só conferimos se cada um
 * também chegou como transação.
 * @param {FaturaPluggy[]} faturas
 * @param {Transacao[]} txs transações da mesma conta de cartão
 * @param {string} hoje dia civil em Belém
 */
export function conferirFaturas(faturas, txs, hoje) {
  const ordenadas = [...faturas].sort((a, b) => a.dueDate.localeCompare(b.dueDate))
  return ordenadas.map((f, i) => {
    const fechamento = diaOuNull(f.billClosingDate)
    const vencimento = f.dueDate.slice(0, 10)
    const fechada = fechamento !== null ? fechamento < hoje : vencimento <= hoje
    const total = paraCentavos(f.totalAmount)
    const doBill = txs.filter((t) => t.billId === f.id && t.amountCents !== null)
    // Despesa é negativa no formato do app; o total da fatura é positivo.
    const soma = -somar(doBill)
    const somaSemCreditos = -somar(doBill.filter((t) => (t.amountCents ?? 0) < 0))

    const fechamentoAnterior = diaOuNull(ordenadas[i - 1]?.billClosingDate)
    const doPeriodo =
      fechamento !== null && fechamentoAnterior !== null
        ? txs.filter(
            (t) => t.amountCents !== null && t.date > fechamentoAnterior && t.date <= fechamento,
          )
        : null

    /** @type {Record<string, { n: number, comoTransacao: number }>} */
    const encargos = {}
    const candidatos = doBill.length > 0 ? doBill : (doPeriodo ?? [])
    const usados = new Set()
    for (const c of f.financeCharges ?? []) {
      const valor = paraCentavos(c.amount)
      const tipo = encargos[c.type] ?? { n: 0, comoTransacao: 0 }
      tipo.n += 1
      const achada = candidatos.find((t) => !usados.has(t.id) && t.amountCents === -(valor ?? NaN))
      if (achada) {
        usados.add(achada.id)
        tipo.comoTransacao += 1
      }
      encargos[c.type] = tipo
    }
    const temEncargo = (f.financeCharges ?? []).some(
      (c) => ENCARGOS_REAIS.has(c.type) && (paraCentavos(c.amount) ?? 0) > 0,
    )
    return {
      mes: vencimento.slice(0, 7),
      fechada,
      temFechamento: fechamento !== null,
      nPeloBillId: doBill.length,
      diferenca: total === null || doBill.length === 0 ? null : total - soma,
      diferencaSemCreditos: total === null || doBill.length === 0 ? null : total - somaSemCreditos,
      diferencaPeloPeriodo: total === null || doPeriodo === null ? null : total + somar(doPeriodo),
      temEncargo,
      encargos,
    }
  })
}

/** @param {string | null | undefined} texto */
function diaOuNull(texto) {
  const dia = typeof texto === 'string' ? texto.slice(0, 10) : ''
  return isLocalDate(dia) ? dia : null
}

/** @param {Transacao[]} txs */
function somar(txs) {
  return txs.reduce((s, t) => s + (t.amountCents ?? 0), 0)
}

/**
 * Parcelas: os campos vêm? E a fatura que o app calcularia (statementOf) é a
 * mesma do billId do banco?
 * @param {Transacao[]} txs
 * @param {FaturaPluggy[]} faturas
 * @param {Ciclo | null} ciclo
 */
export function conferirParcelas(txs, faturas, ciclo) {
  const parcelas = txs.filter((t) => t.installmentNumber !== null)
  const mesDoBill = new Map(faturas.map((f) => [f.id, f.dueDate.slice(0, 7)]))
  const comparaveis = parcelas.filter((t) => t.billId !== null && mesDoBill.has(t.billId))
  let concordam = null
  if (ciclo !== null) {
    concordam = comparaveis.filter(
      (t) => statementOf(t.date, ciclo).month === mesDoBill.get(/** @type {string} */ (t.billId)),
    ).length
  }
  return {
    n: parcelas.length,
    comTotal: parcelas.filter((t) => t.totalInstallments !== null).length,
    comBillId: parcelas.filter((t) => t.billId !== null).length,
    comparaveis: comparaveis.length,
    concordam,
  }
}

/**
 * Fechamento e vencimento do banco × os do app (dia fixo por conta).
 * @param {FaturaPluggy[]} faturas
 * @param {Ciclo} ciclo
 */
export function compararDatasCartao(faturas, ciclo) {
  return [...faturas]
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate))
    .map((f) => {
      const vencimento = f.dueDate.slice(0, 10)
      const app = statementPeriod(vencimento.slice(0, 7), ciclo)
      const fechamento = diaOuNull(f.billClosingDate)
      return {
        mes: vencimento.slice(0, 7),
        fechamentoBanco: fechamento,
        fechamentoApp: app.closesOn,
        difFechamento: fechamento === null ? null : diaNumero(fechamento) - diaNumero(app.closesOn),
        vencimentoBanco: vencimento,
        vencimentoApp: app.dueOn,
        difVencimento: diaNumero(vencimento) - diaNumero(app.dueOn),
      }
    })
}

/**
 * O mínimo para comparar duas rodadas: sem descrição, sem nome de conta e sem
 * o hash do core (a identidade é o id da Pluggy).
 * @param {{ itemId: string, banco: string, lastUpdatedAt: string | null }[]} itens
 * @param {Transacao[]} txs
 * @param {string} geradoEm
 * @param {{ de: string, ate: string } | null} [periodo] o dateFrom/dateTo consultado
 */
export function retrato(itens, txs, geradoEm, periodo = null) {
  return {
    versao: 1,
    geradoEm,
    /** @type {{ de: string, ate: string } | null} */
    periodo,
    itens,
    transacoes: txs.map(
      /** @returns {TransacaoRetrato} */
      (t) => ({
        id: t.id,
        itemId: t.itemId,
        accountId: t.accountId,
        date: t.date,
        amountCents: t.amountCents,
        status: t.status,
        createdAt: t.createdAt,
        updatedAt: t.updatedAt,
        billId: t.billId,
        installmentNumber: t.installmentNumber,
        totalInstallments: t.totalInstallments,
      }),
    ),
  }
}

/**
 * @typedef {ReturnType<typeof retrato>} Retrato
 */

/**
 * Estabilidade dos ids entre duas rodadas, por item (banco).
 * @param {Retrato} a rodada mais antiga
 * @param {Retrato} b rodada mais nova
 */
export function compararRetratos(a, b) {
  const horas = (Date.parse(b.geradoEm) - Date.parse(a.geradoEm)) / 3_600_000
  const intervaloOk = Number.isFinite(horas) && horas >= PORTA.horasMinimasEntreRodadas
  return a.itens.map((item) => {
    const itemB = b.itens.find((i) => i.itemId === item.itemId)
    const txA = a.transacoes.filter((t) => t.itemId === item.itemId)
    const txB = b.transacoes.filter((t) => t.itemId === item.itemId)
    const lastUpdatedMudou =
      itemB !== undefined &&
      item.lastUpdatedAt !== null &&
      itemB.lastUpdatedAt !== null &&
      item.lastUpdatedAt !== itemB.lastUpdatedAt
    const atualizou = intervaloOk && lastUpdatedMudou

    // A janela é a interseção dos períodos consultados; retrato antigo (sem
    // período) cai nas datas das próprias transações.
    const janela = a.periodo && b.periodo ? intersecao(a.periodo, b.periodo) : janelaComum(txA, txB)
    const porIdB = new Map(txB.map((t) => [t.id, t]))
    const idsA = new Set(txA.map((t) => t.id))
    const naJanela = janela
      ? txA.filter((t) => t.date >= janela.de && t.date <= janela.ate && t.status === 'POSTED')
      : []
    const presentes = naJanela.filter((t) => porIdB.has(t.id)).length
    const sumidos = naJanela.filter((t) => !porIdB.has(t.id))
    const novosEmB = txB.filter((t) => !idsA.has(t.id))
    let trocaramDeId = 0
    const usados = new Set()
    for (const s of sumidos) {
      const par = novosEmB.find(
        (t) =>
          !usados.has(t.id) &&
          t.accountId === s.accountId &&
          t.date === s.date &&
          t.amountCents === s.amountCents,
      )
      if (par) {
        usados.add(par.id)
        trocaramDeId += 1
      }
    }

    const pendentesA = janela
      ? txA.filter((t) => t.status === 'PENDING' && t.date >= janela.de && t.date <= janela.ate)
      : []
    let viraramPostadas = 0
    let mudaramValor = 0
    let sumiram = 0
    for (const p of pendentesA) {
      const depois = porIdB.get(p.id)
      if (!depois) {
        sumiram += 1
        continue
      }
      if (depois.status === 'POSTED') viraramPostadas += 1
      if (depois.amountCents !== p.amountCents) mudaramValor += 1
    }
    const mudaramStatus = txA.filter((t) => {
      const depois = porIdB.get(t.id)
      return depois !== undefined && depois.status !== t.status
    })
    const createdAtMudou = mudaramStatus.filter(
      (t) => porIdB.get(t.id)?.createdAt !== t.createdAt,
    ).length

    const estabilidade = razao(presentes, naJanela.length)
    return {
      itemId: item.itemId,
      banco: item.banco,
      atualizou,
      intervaloOk,
      lastUpdatedMudou,
      janela,
      nNaJanela: naJanela.length,
      presentes,
      sumidos: sumidos.length,
      trocaramDeId,
      pendentes: {
        n: pendentesA.length,
        viraramPostadas,
        mudaramValor,
        sumiram,
      },
      mudaramStatus: mudaramStatus.length,
      createdAtMudou,
      vereditos: {
        atualizou: /** @type {Veredito} */ (atualizou ? 'passou' : 'não testado'),
        ids: atualizou
          ? veredito(estabilidade, (x) => x >= PORTA.idsEstaveisMinimo)
          : /** @type {Veredito} */ ('não testado'),
        pendentes: vereditoPendentes(atualizou, pendentesA.length, viraramPostadas, sumiram),
      },
    }
  })
}

/**
 * PENDING vira POSTED sem trocar de id? Sumir é falha (pode ser pré-autorização
 * cancelada, mas a pessoa confere no --detalhe); ninguém virar ainda é "não testado".
 * @returns {Veredito}
 */
function vereditoPendentes(
  /** @type {boolean} */ atualizou,
  /** @type {number} */ n,
  /** @type {number} */ viraram,
  /** @type {number} */ sumiram,
) {
  if (!atualizou || n === 0) return 'não testado'
  if (sumiram > 0) return 'falhou'
  return viraram > 0 ? 'passou' : 'não testado'
}

/**
 * @param {{ de: string, ate: string }} a
 * @param {{ de: string, ate: string }} b
 */
function intersecao(a, b) {
  const de = a.de > b.de ? a.de : b.de
  const ate = a.ate < b.ate ? a.ate : b.ate
  return de > ate ? null : { de, ate }
}

/**
 * @param {TransacaoRetrato[]} a
 * @param {TransacaoRetrato[]} b
 */
function janelaComum(a, b) {
  const da = a.map((t) => t.date).sort()
  const db = b.map((t) => t.date).sort()
  const [inicioA, fimA, inicioB, fimB] = [da[0], da.at(-1), db[0], db.at(-1)]
  if (!inicioA || !fimA || !inicioB || !fimB) return null
  const de = inicioA > inicioB ? inicioA : inicioB
  const ate = fimA < fimB ? fimA : fimB
  return de > ate ? null : { de, ate }
}
