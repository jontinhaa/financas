/**
 * Abre o APK num emulador ligado, passa pelas telas da demonstração (dados
 * inventados) e guarda uma foto de cada. Falha se o app cair ou se faltar tela.
 *
 *   node scripts/fotos.mjs <apk> <pasta> [1|2]
 *   node scripts/fotos.mjs --partes [1|2]    só diz o que há para fazer
 *
 * O passeio inteiro leva uns 50 minutos no GitHub: vai em duas metades, cada uma no seu
 * emulador. Sem o número, faz tudo.
 */
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'

const HALVES = {
  1: [
    'Início',
    'Contas e cartão',
    'Financin',
    'Lançar',
    'Lançamentos e busca',
    'Planos',
    'Painéis',
  ],
  2: [
    'Cuidar do mês',
    'Folhas',
    'Retrospectiva',
    'Ajustes',
    'Fora do app',
    'Do site',
    'Regras e tags',
    'Dívidas',
    'Lupa',
    'Letra grande',
  ],
}
const [apk, folder, half] = process.argv.slice(2)
const APP = 'com.korakitech.fin4n.dev'
/** Para conferir uma correção sem o passeio inteiro: { "rodada": 1, "partes": ["Lançar"] }. */
const { partes: only } = JSON.parse(
  readFileSync(new URL('../fotos-teste.json', import.meta.url), 'utf8'),
)
const partsOf = (which) =>
  (which === undefined ? Object.values(HALVES).flat() : HALVES[which]).filter(
    (name) => only === undefined || only.includes(name),
  )
if (apk === '--partes') {
  console.log(partsOf(folder).join(', '))
  process.exit()
}
if (apk === undefined || folder === undefined) throw new Error('Uso: fotos.mjs <apk> <pasta> [1|2]')
const todo = new Set(partsOf(half))

const adb = (...args) =>
  execFileSync('adb', args, {
    maxBuffer: 64 * 1024 * 1024,
    timeout: args[0] === 'install' || args[0] === 'wait-for-device' ? 180_000 : 45_000,
  })

/** O emulador às vezes congela inteiro: sai com 75, e o workflow liga outro e tenta de novo. */
process.on('uncaughtException', (error) => {
  console.error(error)
  process.exit(error.code === 'ETIMEDOUT' ? 75 : 1)
})
const shell = (...args) => adb('shell', ...args).toString()

async function until(what, check, seconds = 60) {
  const end = Date.now() + seconds * 1000
  let reason = ''
  while (Date.now() < end) {
    try {
      const found = check()
      if (found) return found
      reason = ''
    } catch (error) {
      // Ainda não respondeu.
      reason = ` (${error.message})`
    }
    await wait(1000)
  }
  throw new Error(`Não apareceu: ${what}${reason}`)
}

function dump() {
  const said = shell('uiautomator', 'dump', '/sdcard/tela.xml')
  // Tela que nunca para de se mexer não deixa o Android listar as peças.
  if (!said.includes('dumped')) throw new Error(said.trim())
  const tree = shell('cat', '/sdcard/tela.xml')
  if ((tree.match(/<node /g) ?? []).length < 2) throw new Error('o app não respondeu à listagem')
  return tree
}

/** Daqui para baixo são os botões do Android: um toque ali sai do app. */
const FLOOR = 2230

/**
 * Centro do elemento com este texto ou esta descrição. Vale o último da tela, que é
 * desenhado por cima: o Android também lista o que está atrás de uma folha.
 */
function find(label, which = 'last') {
  let found = null
  for (const [node] of dump().matchAll(/<node [^>]*>/g)) {
    const text = /\btext="([^"]*)"/.exec(node)?.[1] ?? ''
    const description = /content-desc="([^"]*)"/.exec(node)?.[1] ?? ''
    if (!label.test(text) && !label.test(description)) continue
    const box = /bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/.exec(node)
    if (box === null) continue
    const [x1, y1, x2, y2] = box.slice(1).map(Number)
    if (x2 <= x1 || y2 <= y1 || (y1 + y2) / 2 > FLOOR) continue
    found = [Math.round((x1 + x2) / 2), Math.round((y1 + y2) / 2)]
    if (which === 'first') return found
  }
  return found
}

const look = () => shell('screencap | md5sum').trim()

/**
 * Espera a tela parar: duas leituras iguais seguidas. Prazo fixo gastava uns dez minutos
 * do passeio olhando tela parada, e ele deixou de caber numa rodada. `most` é o prazo
 * para o que nunca para, como o cursor de um campo.
 */
async function still(least, most) {
  const end = Date.now() + most
  await wait(least)
  let last = ''
  while (Date.now() < end) {
    const now = look()
    if (now === last) return
    last = now
    await wait(300)
  }
}

const see = (label, seconds, which) => until(String(label), () => find(label, which), seconds)
async function tap(label, which) {
  const [x, y] = await see(label, 60, which)
  shell('input', 'tap', String(x), String(y))
  await still(500, 1800)
}
/** O que está na tela agora; no meio de uma troca de tela, o Android demora a listar. */
const glance = (label) => until('a lista de peças da tela', () => ({ at: find(label) }), 30)
/**
 * Rola até a peça aparecer acima da doca: a tela cresce, e o número de roladas muda.
 * Devagar, senão o embalo pula a peça. No fim da tela, volta procurando para cima: a aba
 * guarda onde a rolagem parou.
 */
async function reach(label) {
  let down = true
  for (let i = 0; i < 40; i++) {
    const { at } = await glance(label)
    if (at !== null && at[1] > 350 && at[1] < 1850) return
    if (at !== null) down = at[1] >= 1850
    const moved = down ? await swipe(1700, 900, 1200) : await swipe(900, 1700, 1200)
    // Presa na beirada, mas à vista: dá para tocar.
    if (!moved && at !== null) return
    if (!moved) down = !down
  }
  throw new Error(`Rolei e não achei: ${label}`)
}
/**
 * Escreve letra por letra, como gente: de uma vez só, o emulador (que desenha sem placa
 * de vídeo) engasga e o Android joga fora as letras que faltam.
 */
async function type(label, text) {
  await tap(label)
  await settle()
  for (const letter of text.match(/%s|./g) ?? []) {
    // Entre aspas: sem elas, o shell do Android troca "?" pelo nome de uma pasta.
    shell('input', 'text', `'${letter}'`)
    await wait(300)
  }
  await wait(1500)
}
/** Voltar só com o teclado aberto: sem ele, o gesto sai da tela. */
async function hideKeyboard() {
  if (!shell('dumpsys', 'input_method').includes('mInputShown=true')) return
  shell('input', 'keyevent', 'BACK')
  await wait(1200)
}
/**
 * Diz se a tela mudou. Espera ela mudar e só então parar: o emulador atrasa, e a foto
 * saía igual à anterior, com a rolagem ainda por desenhar.
 */
const swipe = async (from, to, ms = 500) => {
  const before = look()
  shell('input', 'swipe', '540', String(from), '540', String(to), String(ms))
  const end = Date.now() + 1500
  while (look() === before) {
    if (Date.now() > end) return false
    await wait(150)
  }
  await still(300, 3000)
  return true
}
/** Uma foto por tela até o fim da rolagem. */
async function photosDown(names) {
  for (const name of names) {
    if (!(await swipe(1900, 700))) return
    photo(name)
  }
}
/** O emulador desenha devagar: espera a animação acabar de verdade. */
const settle = () => still(1500, 5000)
function photo(name) {
  writeFileSync(path.join(folder, `${name}.png`), adb('exec-out', 'screencap', '-p'))
  console.log(`foto: ${name}`)
}

function running() {
  try {
    return shell('pidof', APP).trim() !== ''
  } catch {
    return false
  }
}

adb('wait-for-device')
await until('Android ligado', () => shell('getprop', 'sys.boot_completed').trim() === '1', 300)
await until('gerenciador de pacotes', () => shell('pm', 'path', 'android').includes('package:'))
adb('install', '-r', apk)
shell('logcat', '-c')

/** Abre o app do zero na demonstração, com ou sem as duas primeiras fotos. */
async function open(withPhotos) {
  shell('am', 'force-stop', APP)
  shell('monkey', '-p', APP, '-c', 'android.intent.category.LAUNCHER', '1')
  await wait(8000)
  if (!running()) throw new Error('O app fechou ao abrir.')
  await see(/Ver com dados inventados/, 120)
  if (withPhotos) photo('01-entrar')
  await tap(/Ver com dados inventados/)
  await see(/^Gasto em /)
  await settle()
  if (withPhotos) photo('02-inicio')
}

/**
 * Um trecho do passeio. Se falha, fotografa onde parou e o próximo começa com o app
 * aberto do zero: uma tela com problema não esconde as outras.
 */
let broken = false
async function part(name, walk) {
  if (!Object.values(HALVES).flat().includes(name)) throw new Error(`Trecho sem metade: ${name}`)
  if (!todo.has(name)) return
  try {
    if (broken) await open(false)
    broken = false
    await walk()
  } catch (error) {
    // Emulador congelado: não adianta seguir.
    if (error.code === 'ETIMEDOUT') throw error
    console.error(`${name}:`, error)
    process.exitCode = 1
    broken = true
    const slug = name.toLowerCase().replace(/[^a-zà-ú]+/g, '-')
    photo(`99-parou-em-${slug}`)
    try {
      writeFileSync(path.join(folder, `99-parou-em-${slug}.xml`), shell('cat', '/sdcard/tela.xml'))
    } catch {
      // Sem a lista de peças: a foto já mostra a tela.
    }
  }
}

try {
  await open(half !== '2')
  await part('Início', async () => {
    await tap(/^De onde vem essa conta$|^Livre por dia até /)
    await settle()
    photo('02b-de-onde-vem')
    await tap(/^Fechar$/)
    await settle()
    await photosDown(['03', '04', '05', '05b', '05c', '05d'].map((n) => `${n}-inicio-rolado`))
  })
  await part('Contas e cartão', async () => {
    // Do alto: rolado demais, o caminho para Contas já teria passado.
    for (let i = 0; i < 6; i++) await swipe(700, 1900)
    await reach(/^Contas$/)
    await tap(/^Contas$/)
    await see(/O cartão fica fora/)
    await settle()
    photo('06-contas')
    await reach(/^Conferir saldo com o banco$/)
    await tap(/^Conferir saldo com o banco$/)
    await tap(/^Carteira$/)
    await type(/^Saldo no banco$/, '12000')
    await hideKeyboard()
    await tap(/^Conferir$/)
    await see(/^O banco tem /)
    await settle()
    photo('06g-conferir-saldo')
    await tap(/^Fechar$/)
    await settle()
    for (let i = 0; i < 3; i++) await swipe(700, 1900)
    await tap(/^Cartão Norte, /)
    await see(/^Registrar pagamento$/)
    await settle()
    photo('06b-fatura')
    await tap(/^Registrar pagamento$/)
    await settle()
    photo('06c-pagar')
    await tap(/^Fechar$/)
    await settle()
    await tap(/^Voltar$/)
    await see(/O cartão fica fora/)
    await tap(/^Voltar$/)
    await settle()
    for (let i = 0; i < 6; i++) await swipe(700, 1900)
  })
  await part('Financin', async () => {
    await tap(/^Lance ou pergunte ao Financin$/)
    await see(/^Mensagem para o Financin$/)
    await settle()
    photo('06d-financin')
    await type(/^Mensagem para o Financin$/, 'tacaca%s25')
    shell('input', 'keyevent', '66')
    await see(/^Ajustar$/)
    await settle()
    photo('06e-financin-lancar')
    await type(/^Mensagem para o Financin$/, 'quanto%sposso%sgastar')
    shell('input', 'keyevent', '66')
    await see(/por dia/)
    await settle()
    photo('06f-financin-resposta')
    await tap(/^Fechar a conversa$/)
    await settle()
  })
  await part('Lançar', async () => {
    await tap(/^Novo lançamento$/)
    await see(/^Lançar$/)
    for (const key of ['3', '2', '5', '0']) await tap(new RegExp(`^${key}$`))
    await settle()
    photo('07-lancar')
    await type(/^Descrição$/, 'Tacaca')
    await settle()
    photo('07c-teclado')
    shell('input', 'keyevent', '66')
    await wait(1500)
    await tap(/^Lançar$/)
    // O aviso some em segundos, antes de o Android terminar de listar as peças.
    photo('07d-lancado')
    await see(/^Gasto em /)
    await settle()
    // Por último: nesta folha o Android já parou de listar as peças, e levou as outras fotos.
    await tap(/^Novo lançamento$/)
    await tap(/^Categoria: /)
    await see(/^Nova categoria$/)
    await settle()
    photo('07b-categoria')
    await tap(/^Voltar de Categoria$/)
    await tap(/^Fechar$/)
    await settle()
  })
  await part('Lançamentos e busca', async () => {
    await settle()
    await tap(/^Lançamentos$/)
    await see(/^Mês anterior$/)
    await settle()
    photo('08-lancamentos')
    await tap(/, Cartão Norte$/, 'first')
    await see(/^Categoria$/)
    await settle()
    photo('09-detalhe')
    shell('input', 'keyevent', 'BACK')
    await settle()
    await tap(/^\d+ para conferir$/)
    await see(/^Conferir$/)
    await settle()
    photo('09c-conferir')
    await photosDown(['09d-conferir', '09e-conferir'])
    await tap(/^Voltar$/)
    await settle()
    await tap(/^Buscar em todos os meses$/)
    await settle()
    shell('input', 'text', 'mercado')
    await see(/^\d+ lançamentos/)
    await settle()
    photo('09b-busca')
    shell('input', 'keyevent', 'BACK')
    await wait(1000)
    if ((await glance(/^Filtros$/)).at !== null) await tap(/^Voltar$/)
    await settle()
  })
  await part('Planos', async () => {
    // Rolada para baixo, a doca encolhe e as abas somem.
    await swipe(700, 1900)
    await tap(/^Planos$/)
    await see(/^Separado para o que você quer$/)
    await settle()
    photo('10-planos')
    await tap(/^Notebook\. /)
    await see(/^Quando dá$/)
    await settle()
    photo('10b-plano')
    await swipe(1900, 500)
    photo('10c-plano-meio')
    await swipe(1900, 500)
    photo('10d-plano-custos')
    await tap(/^Voltar$/)
    await settle()
    await reach(/^Vai comprar algo agora/)
    photo('10e-planos-fim')
    await reach(/^Montar outro plano$/)
    await tap(/^Montar outro plano$/)
    await type(/^Seu plano$/, 'quero%suma%smoto%sde%s12%smil')
    shell('input', 'keyevent', '66')
    await see(/^Moto, /)
    await hideKeyboard()
    await settle()
    photo('10f-plano-novo')
    await tap(/^Voltar$/)
    await settle()
    await reach(/^Vai comprar algo agora/)
    await tap(/^Vai comprar algo agora/)
    for (const key of ['3', '0', '0', '0', '0']) await tap(new RegExp(`^${key}$`))
    await tap(/^Banco Norte, à vista$/)
    await tap(/^Ver o que muda$/)
    await settle()
    photo('10g-e-se-comprar')
    await tap(/^Voltar$/)
    await settle()
    await reach(/^Nova meta/)
    photo('10h-metas')
    await tap(/^Viagem para a praia/)
    await see(/^Nome da meta$/)
    await settle()
    photo('10i-meta')
    await tap(/^Fechar$/)
    await settle()
  })
  await part('Painéis', async () => {
    // Rolada para baixo, a doca encolhe e as abas somem.
    for (let i = 0; i < 2; i++) await swipe(700, 1900)
    await tap(/^Painéis$/)
    await see(/Para onde foi/)
    await settle()
    photo('11-paineis')
    // A ordem das categorias muda com o que já foi lançado: a linha pode cair sob a doca.
    await reach(/^Mercado, /)
    await tap(/^Mercado, /)
    await settle()
    photo('11b-paineis-categoria')
    await photosDown(['c', 'd', 'e', 'f', 'g', 'h'].map((part) => `11${part}-paineis`))
    await reach(/^Como o mês deve fechar/)
    await tap(/^Como o mês deve fechar/)
    await settle()
    photo('11j-previsao')
    await tap(/^Fechar$/)
    await settle()
  })
  await part('Cuidar do mês', async () => {
    // As três primeiras moram nos atalhos do Início; as outras, em "Rever o mês", nos Painéis.
    for (const [tab, name, title, inside] of [
      [/^Início$/, '11k-contas-a-pagar', /^A pagar$/, /^Falta sair/],
      [null, '11l-orcamento', /^Orçamento$/, /^Com teto$/],
      [null, '11m-te-devem', /^Te devem$/, /^Para receber$/],
      [/^Painéis$/, '11o-sua-semana', /^Sua semana$/, /você gastou$/],
      [null, '11n-fechamento', /^Fechamento$/, /^(Sobraram|Faltaram)$/],
    ]) {
      if (tab !== null) {
        // Rolada para baixo, a doca encolhe e as abas somem.
        for (let i = 0; i < 6; i++) if (!(await swipe(700, 1900))) break
        await tap(tab)
        await settle()
      }
      await reach(title)
      await tap(title)
      await see(inside)
      await settle()
      photo(name)
      if (await swipe(1800, 500)) photo(`${name}-2`)
      await tap(/^(Voltar|Fechar)$/)
      await settle()
    }
  })
  await part('Folhas', async () => {
    await tap(/^Início$/)
    for (let i = 0; i < 6; i++) await swipe(700, 1900)
    await reach(/^A pagar$/)
    await tap(/^A pagar$/)
    await see(/^Falta sair/)
    await reach(/^Escola de inglês$/)
    await tap(/^Escola de inglês$/)
    await see(/^Excluir a conta$/)
    await settle()
    photo('14-conta-aberta')
    await tap(/^Mudar a conta$/)
    await see(/^Vencimento$/)
    await settle()
    photo('14b-mudar-conta')
    await tap(/^Fechar$/)
    await settle()
    await tap(/^Voltar$/)
    await settle()
  })
  await part('Retrospectiva', async () => {
    await tap(/^Painéis$/)
    await reach(/^Sua retrospectiva/)
    await tap(/^Sua retrospectiva/)
    for (let i = 1; i <= 6; i++) {
      await settle()
      photo(`11h-retro-${String(i)}`)
      if (i < 6) await tap(/^Próxima tela$/)
    }
    await tap(/^Fechar$/)
    await settle()
  })
  await part('Ajustes', async () => {
    await tap(/^Ajustes$/)
    await see(/^Proteção$/)
    await settle()
    photo('12-ajustes')
    await tap(/^Avisos$/)
    await see(/^Me avise no celular$/)
    // A permissão já dada: o pedido do Android cobriria a foto.
    shell('pm', 'grant', APP, 'android.permission.POST_NOTIFICATIONS')
    await tap(/^Contas e faturas$/)
    await settle()
    photo('12b-avisos')
    await tap(/^Voltar$/)
    await settle()
    await tap(/^Voltar$/)
    await settle()
    await tap(/^Início$/)
    await tap(/^Esconder valores$/)
    await settle()
    photo('12c-escondidos')
    await tap(/^Mostrar valores$/)
  })
  await part('Fora do app', async () => {
    await tap(/^Início$/)
    for (let i = 0; i < 6; i++) await swipe(700, 1900)
    await tap(/^Ajustes$/)
    await reach(/^Compras do banco$/)
    await tap(/^Compras do banco$/)
    // Na demonstração, um aviso inventado espera a pessoa.
    await see(/^Padaria Aurora$|^Nada para lançar$/)
    await settle()
    photo('13-compras-do-banco')
    await tap(/^Voltar$/)
    await settle()
    for (let i = 0; i < 3; i++) await swipe(1700, 500)
    photo('13b-ajustes-fim')
    await reach(/^O que mudou$/)
    await tap(/^O que mudou$/)
    await settle()
    photo('13c-versao')
    // De volta ao Início: o próximo trecho começa pelas abas.
    for (let i = 0; i < 2; i++) {
      await tap(/^Voltar$/)
      await settle()
    }
  })
  await part('Do site', async () => {
    // Rolada para baixo, a doca encolhe e as abas somem: primeiro volta ao topo.
    for (let i = 0; i < 6; i++) await swipe(700, 1900)
    await tap(/^Início$/)
    await tap(/^Ajustes$/)
    await see(/^Proteção$/)
    await settle()
    photo('15-ajustes')
    for (const [name, title, inside] of [
      ['15b-seguranca', /^Segurança$/, /^Trocar a senha$/],
      ['15c-seus-dados', /^Seus dados$/, /^Salvar no celular$/],
      ['15d-apps-conectados', /^Apps conectados$/, /^Conectado /],
      ['15e-vigias', /^O que os vigias viram$/, /^Dispensar: /],
      ['15f-telegram', /^Telegram$/, /^Vincular o Telegram$/],
      ['15g-categorias', /^Categorias$/, /^Gastos$/],
    ]) {
      await reach(title)
      await tap(title)
      await see(inside)
      await settle()
      photo(name)
      if (name === '15b-seguranca') {
        // Os acontecimentos ficam no fim da tela.
        for (let i = 0; i < 3; i++) await swipe(1700, 700)
        await see(/^Dados exportados/)
        await settle()
        photo('15b2-seguranca-fim')
      }
      if (name === '15e-vigias') {
        await tap(/^Escolher os vigias$/)
        await reach(/^Cobrança repetida$/)
        await settle()
        photo('15l-escolher-vigias')
        await tap(/^Voltar$/)
        await settle()
      }
      await tap(/^Voltar$/)
      await settle()
    }
    photo('15h-ajustes-meio')
    await tap(/^Voltar$/)
    await settle()
  })
  await part('Regras e tags', async () => {
    for (let i = 0; i < 2; i++) await swipe(700, 1900)
    await tap(/^Ajustes$/)
    await reach(/^Categorias$/)
    await tap(/^Categorias$/)
    await see(/^Gastos$/)
    // No fim da tela: a peça nunca sobe até onde o `reach` a espera.
    for (let i = 0; i < 2; i++) await swipe(1700, 700)
    photo('15i-categorias-fim')
    await tap(/^Tags$/)
    await see(/^Casa nova$/)
    await settle()
    photo('15m-tags')
    await tap(/^Voltar$/)
    await settle()
    await tap(/^Regras$/)
    await see(/^Mercado Igarap[eé]$/)
    await settle()
    photo('15j-regras')
    await tap(/^Voltar$/)
    await settle()
    await tap(/^Voltar$/)
    await settle()
    for (let i = 0; i < 6; i++) await swipe(1700, 700)
    photo('15k-ajustes-fim')
    await tap(/^Voltar$/)
    await settle()
  })
  await part('Dívidas', async () => {
    for (let i = 0; i < 2; i++) await swipe(700, 1900)
    await tap(/^Painéis$/)
    await reach(/^Sair das dívidas$/)
    await tap(/^Sair das dívidas$/)
    await type(/^Quanto você deve$/, '250000')
    await type(/^Juros ao mês, em %$/, '10')
    await hideKeyboard()
    photo('16-dividas')
    await type(/^Quanto dá para pagar, no total$/, '40000')
    await hideKeyboard()
    await tap(/^Calcular$/)
    await settle()
    photo('16b-dividas-plano')
    await tap(/^Voltar$/)
    await settle()
  })
  await part('Lupa', async () => {
    for (let i = 0; i < 2; i++) await swipe(700, 1900)
    await tap(/^Lançamentos$/)
    await tap(/^Buscar em todos os meses$/)
    await settle()
    shell('input', 'text', 'dia%smais%sgastao')
    await see(/^(A tela que responde|Telas)$/)
    await hideKeyboard()
    await settle()
    photo('17-lupa')
    await tap(/^Voltar$/)
    await settle()
  })
  await part('Letra grande', async () => {
    // Celular estreito (360 dp) com a letra grande do Android: o pior caso do desenho.
    shell('wm', 'density', '480')
    shell('settings', 'put', 'system', 'font_scale', '1.5')
    await wait(6000)
    // Trocar a letra pode recriar a tela e voltar para a entrada da demonstração.
    if ((await glance(/Ver com dados inventados/)).at !== null)
      await tap(/Ver com dados inventados/)
    // Com letra grande, as abas ficam recolhidas num botão.
    const tab = async (name) => {
      if ((await glance(/^Mostrar as abas$/)).at !== null) await tap(/^Mostrar as abas$/)
      await tap(name)
    }
    await tab(/^Início$/)
    await see(/^Gasto em /)
    await settle()
    photo('20-grande-inicio')
    await swipe(1700, 700)
    photo('21-grande-inicio-meio')
    for (let i = 0; i < 3; i++) await swipe(700, 1900)
    await tab(/^Lançamentos$/)
    await see(/^Mês anterior$/)
    await settle()
    photo('22-grande-lancamentos')
    await tab(/^Painéis$/)
    await see(/Para onde foi/)
    await settle()
    photo('23-grande-paineis')
    await tap(/^Ajustes$/)
    await see(/^Segurança$/)
    await settle()
    photo('24-grande-ajustes')
  })
} catch (error) {
  console.error(error)
  process.exitCode = error.code === 'ETIMEDOUT' ? 75 : 1
}
// Com o emulador morto, nada disto responde: não pode esconder a falha de verdade.
try {
  if (process.exitCode === 75) photo('99-parou-aqui')
  writeFileSync(
    path.join(folder, `registro${half ?? ''}.txt`),
    adb('logcat', '-d', '-v', 'brief', '*:W'),
  )
} catch (error) {
  console.error(error.message)
}
if (process.exitCode !== undefined) process.exit()
if (!running()) throw new Error('O app caiu.')
