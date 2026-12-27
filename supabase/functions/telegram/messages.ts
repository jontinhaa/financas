/**
 * Textos e botões do bot, num lugar só. Mesmas regras de voz dos vigias
 * (ADR 0009): frase curta, coloquial, com o número e o próximo passo, sem
 * bronca e com no máximo um emoji por mensagem. Tudo em texto puro (sem
 * parse_mode): a descrição digitada nunca vira marcação.
 */
import type { PhraseFailure } from '../../../packages/core/src/phrase/entryPhrase.ts'
import type { MonthSummary } from '../../../packages/core/src/dashboard/monthSummary.ts'
import { monthName } from '../../../packages/core/src/monitors/catalog.ts'
import type { Cents } from '../../../packages/core/src/money.ts'
import type { LocalDate } from '../../../packages/core/src/time.ts'
import { encodeCallback, encodeWishCallback, type CallbackMode } from './callback.ts'
import { dayLabel, joinList, money, signedMoney } from './format.ts'

export interface InlineButton {
  text: string
  callback_data: string
}
export interface InlineKeyboard {
  inline_keyboard: InlineButton[][]
}

export const EXAMPLE = 'almoço 32 inter'

export const TEXTS = {
  welcome: `Pronto, vinculado! 🎉\nManda um gasto assim: ${EXAMPLE}\n/ajuda mostra o resto.`,
  linkInvalid: 'Esse link venceu ou já foi usado. Gere outro no app, em Ajustes › Telegram.',
  chatInUse:
    'Este chat já está ligado a outra conta. Mande /sair por lá antes de vincular de novo.',
  alreadyLinked:
    'Este chat já está vinculado. Para trocar de conta, mande /sair e gere um link novo no app.',
  help: [
    'Manda o gasto numa frase: descrição, valor e conta.',
    `Ex.: ${EXAMPLE} · mercado 120,50 itau ontem · recebi 800 freela nubank`,
    'Datas: hoje (padrão), ontem, anteontem, dia 5 ou 05/12.',
    'Sem conta na frase, vale a última que você usou aqui.',
    'O lançamento entra pendente: toque em Confirmar, ou ele espera na fila de revisão do app.',
    '',
    'Pergunta também: quanto gastei com mercado esse mês?',
    'Áudio também vale (até 30 segundos), se a transcrição estiver ligada em Ajustes › IA.',
    '',
    'Antes de comprar: posso comprar um celular de 2400 em 10x no inter?',
    'Bateu vontade? Guarda na geladeira: quero um fone de 300',
    '',
    '/saldo: saldo de cada conta',
    '/mes: resumo do mês',
    '/revisar: fila de revisão, um por vez',
    '/geladeira: seus desejos guardados',
    '/sair: desvincular este chat',
  ].join('\n'),
  unlinked: 'Desvinculado. Para voltar, gere um link novo no app, em Ajustes › Telegram.',
  unknownCommand: 'Não conheço esse comando. Manda /ajuda para ver o que eu sei.',
  notText: 'Entendo texto e áudio. Manda /ajuda para ver como.',
  error: 'Deu um tropeço aqui. Tenta de novo daqui a pouco.',
  invalidEntry: `Não consegui lançar essa. Tenta assim: ${EXAMPLE}`,
  accountGone: 'Essa conta não está mais ativa. Manda de novo com outra conta.',
  staleButton: 'Esse botão é antigo. Manda /revisar ou um gasto novo.',
  entryMissing: 'Esse lançamento não existe mais. Nada a fazer aqui.',
  noAccounts: 'Você ainda não tem conta. Crie uma no app, em Contas, e volte aqui.',
  emptyQueue: 'Nada na fila de revisão. Tudo em dia 🎉',
  queueDone: 'Fila zerada 🎉',
} as const

/** Teto do áudio de voz, em segundos (aditivo ao ADR 0019). */
export const VOICE_MAX_SECONDS = 30
/** Teto de segundos cobrados por dia (mesmo valor da migration de transcrição). */
export const VOICE_DAILY_SECONDS = 300
const VOICE_EXAMPLE = 'açaí 40 no inter'

/** "1 min 05 s" ou "45 s". */
function durationLabel(seconds: number): string {
  if (seconds < 60) return `${String(seconds)} s`
  const min = Math.floor(seconds / 60)
  const sec = seconds % 60
  return `${String(min)} min ${String(sec).padStart(2, '0')} s`
}

/** Respostas ao áudio. A voz é a neutra do app: personagem é dos vigias. */
export const VOICE_TEXTS = {
  off: `Para eu ouvir áudio, liga a transcrição no app, em Ajustes › IA › Áudio no Telegram. Por texto já dá: ${EXAMPLE}`,
  notConfigured: `Este bot ainda não ouve áudio. Manda por texto: ${EXAMPLE}`,
  tooShort: `Esse áudio ficou curtinho demais. Segura o microfone e fala o gasto: ${VOICE_EXAMPLE}`,
  silent: `Não consegui ouvir nada nesse áudio 🤔 Tenta num lugar mais quieto ou manda por texto: ${EXAMPLE}`,
  tooLongText: `Ouvi um áudio comprido. Fala só o gasto, em poucas palavras: ${VOICE_EXAMPLE}`,
  rateLimited: `Hoje já ouvi o limite de áudio do dia. Amanhã volto a ouvir; por texto continua valendo: ${EXAMPLE}`,
  unavailable: `Não consegui ouvir agora: a transcrição não respondeu. Tenta daqui a pouco ou manda por texto: ${EXAMPLE}`,
  downloadFailed: 'Não consegui baixar esse áudio. Manda de novo daqui a pouco.',
  forwarded: `Áudio encaminhado eu não ouço: pode ter a voz de outra pessoa. Grava um seu aqui ou manda por texto: ${EXAMPLE}`,
  audioFile: `Arquivo de áudio eu não abro. Segura o microfone e grava aqui, até ${String(VOICE_MAX_SECONDS)} segundos.`,
  videoNote: `Vídeo eu não assisto 😅 Grava em áudio, segurando o microfone, ou manda por texto: ${EXAMPLE}`,
} as const

export function voiceTooLongText(seconds: number): string {
  return `Esse áudio tem ${durationLabel(seconds)}, e eu ouço até ${String(VOICE_MAX_SECONDS)} segundos. Fala só o gasto, tipo: ${VOICE_EXAMPLE}`
}

/** Mostra o que foi ouvido antes da resposta: deixa claro por que lançou (ou não). */
export function heardLine(transcript: string): string {
  const text = transcript.length > 200 ? `${transcript.slice(0, 199)}…` : transcript
  return `Ouvi: "${text}"`
}

export function phraseFailureText(reason: PhraseFailure, accountNames: readonly string[]): string {
  const list = joinList(accountNames)
  switch (reason) {
    case 'empty':
    case 'no_amount':
      return `Não achei o valor 🤔 Tenta assim: ${EXAMPLE}`
    case 'too_long':
      return `Frase longa demais. Manda só o gasto: ${EXAMPLE}`
    case 'ambiguous_amount':
      return `Vi mais de um número na frase. Manda um valor só: ${EXAMPLE}`
    case 'installments':
      return 'Compra parcelada ainda não dá pelo bot. Lança pelo app, na tela do cartão.'
    case 'invalid_date':
      return 'Essa data não existe. Tenta ontem, dia 5 ou 05/12.'
    case 'future_date':
      return 'Essa data ainda não chegou. Tenta ontem, dia 5 ou 05/12.'
    case 'no_description':
      return `Faltou dizer o que foi. Tenta assim: ${EXAMPLE}`
    case 'transfer':
      return 'Dinheiro entre suas contas não é gasto. Transferência, por enquanto, só pelo app.'
    case 'card_payment':
      return 'Pagar a fatura não é gasto novo: as compras já contaram. Registra o pagamento pelo app, na fatura.'
    case 'ambiguous_account':
      return `Esse nome bate com mais de uma conta. Usa o nome inteiro: ${list}.`
    case 'needs_account':
      return accountNames.length === 0
        ? TEXTS.noAccounts
        : `Em qual conta? Manda de novo com o nome dela. Suas contas: ${list}.`
  }
}

/**
 * O parser não entendeu e a IA não pôde ajudar. Desligada: diz onde ligar.
 * Sem cota: avisa que volta amanhã. Fora do ar: só a dica do parser.
 */
export function withAiNote(text: string, why: 'off' | 'rate_limited' | 'unavailable'): string {
  if (why === 'off')
    return `${text}
Se quiser, liga a IA no app, em Ajustes › IA: ela tenta entender frases assim.`
  if (why === 'rate_limited')
    return `${text}
A IA já ajudou bastante hoje; amanhã ela volta.`
  return text
}

const QUESTION_EXAMPLE = 'quanto gastei com mercado esse mês?'

export function questionFailureText(
  why: 'off' | 'rate_limited' | 'unavailable' | 'not_understood' | 'too_long',
): string {
  switch (why) {
    case 'off':
      return `Essa eu não entendi. Tenta assim: ${QUESTION_EXAMPLE} Ou liga a IA no app, em Ajustes › IA.`
    case 'rate_limited':
      return `Essa eu não entendi, e a IA já ajudou bastante hoje. Tenta assim: ${QUESTION_EXAMPLE}`
    case 'too_long':
      return `Essa ficou comprida para mim. Manda numa frase só, tipo: ${QUESTION_EXAMPLE}`
    case 'unavailable':
    case 'not_understood':
      return `Essa eu não entendi. Tenta assim: ${QUESTION_EXAMPLE} Também tem /saldo e /mes.`
  }
}

function kindLabel(amountCents: Cents): string {
  return amountCents < 0 ? 'Gasto' : 'Receita'
}

export interface EntryView {
  description: string
  amountCents: Cents
  occurredOn: LocalDate
  accountName: string
  categoryName: string | null
}

/** Cartão do lançamento por frase. `footer` diz o que aconteceu ou o que fazer. */
export function entryCard(view: EntryView, today: LocalDate, footer: string): string {
  return [
    `${kindLabel(view.amountCents)} de ${money(Math.abs(view.amountCents))}: ${view.description}`,
    `Conta: ${view.accountName} · ${dayLabel(view.occurredOn, today)}`,
    `Categoria: ${view.categoryName ?? 'sem categoria'}`,
    footer,
  ].join('\n')
}

export const FOOTERS = {
  pending: 'Confere e toca em Confirmar.',
  pendingAi: 'Li com a ajuda da IA. Confere e toca em Confirmar.',
  pendingVoice: 'Confere o que eu ouvi e toca em Confirmar.',
  pendingVoiceAi: 'Ouvi e li com a ajuda da IA. Confere e toca em Confirmar.',
  confirmed: 'Confirmado ✅',
  already: 'Esse já estava confirmado.',
  pickCategory: 'Escolhe a categoria:',
} as const

export function undoneText(view: EntryView): string {
  return `Desfeito: ${view.description} de ${money(Math.abs(view.amountCents))} não foi lançado.`
}

export function entryKeyboard(transactionId: string): InlineKeyboard {
  const button = (text: string, action: 'c' | 'e' | 'u') => ({
    text,
    callback_data: encodeCallback({ mode: 'p', action, transactionId, categoryId: null }),
  })
  return {
    inline_keyboard: [
      [button('Confirmar', 'c')],
      [button('Editar categoria', 'e'), button('Desfazer', 'u')],
    ],
  }
}

export interface CategoryOption {
  id: string
  label: string
}

/** Até 40 categorias, duas por linha, e o Voltar. */
export const MAX_CATEGORY_BUTTONS = 40

export function categoryKeyboard(
  mode: CallbackMode,
  transactionId: string,
  options: readonly CategoryOption[],
): InlineKeyboard {
  const buttons = options.slice(0, MAX_CATEGORY_BUTTONS).map((o) => ({
    text: o.label,
    callback_data: encodeCallback({ mode, action: 'k', transactionId, categoryId: o.id }),
  }))
  const rows: InlineButton[][] = []
  for (let i = 0; i < buttons.length; i += 2) rows.push(buttons.slice(i, i + 2))
  rows.push([
    {
      text: 'Voltar',
      callback_data: encodeCallback({ mode, action: 'b', transactionId, categoryId: null }),
    },
  ])
  return { inline_keyboard: rows }
}

export interface ReviewView extends EntryView {
  /** Quantos pendentes há na fila, contando este. */
  remaining: number
  /** A categoria vem da sugestão das regras (não está gravada ainda). */
  suggested: boolean
}

export function reviewCard(view: ReviewView, today: LocalDate): string {
  const category =
    view.categoryName === null
      ? 'escolha uma'
      : view.suggested
        ? `${view.categoryName} (sugestão)`
        : view.categoryName
  return [
    `Revisão · ${String(view.remaining)} na fila`,
    `${kindLabel(view.amountCents)} de ${money(Math.abs(view.amountCents))}: ${view.description}`,
    `Conta: ${view.accountName} · ${dayLabel(view.occurredOn, today)}`,
    `Categoria: ${category}`,
  ].join('\n')
}

export function reviewKeyboard(
  transactionId: string,
  suggestedCategoryId: string | null,
): InlineKeyboard {
  const confirm =
    suggestedCategoryId === null
      ? encodeCallback({ mode: 'r', action: 'c', transactionId, categoryId: null })
      : encodeCallback({ mode: 'r', action: 'k', transactionId, categoryId: suggestedCategoryId })
  const button = (text: string, action: 'e' | 's') => ({
    text,
    callback_data: encodeCallback({ mode: 'r', action, transactionId, categoryId: null }),
  })
  return {
    inline_keyboard: [
      [{ text: 'Confirmar', callback_data: confirm }],
      [button('Trocar categoria', 'e'), button('Pular', 's')],
    ],
  }
}

export function reviewDoneText(view: EntryView, confirmed: boolean): string {
  const what = `${view.description} · ${money(Math.abs(view.amountCents))}`
  return confirmed
    ? `Confirmado ✅ ${what} · ${view.categoryName ?? 'sem categoria'}`
    : `Pulado: ${what}`
}

/** Quantos ficam para a tela de Revisão do app, ou '' se nenhum. */
function appOnlyText(appOnly: number): string {
  if (appOnly === 0) return ''
  const what =
    appOnly === 1
      ? '1 pede o app (pagamento de fatura ou possível duplicado)'
      : `${String(appOnly)} pedem o app (pagamento de fatura ou possível duplicado)`
  return ` ${what}: confere em Revisão.`
}

/** Fim da fila depois de revisar: o que ficou pulado e o que é do app. */
export function reviewEndText(skipped: number, appOnly = 0): string {
  if (skipped === 0 && appOnly === 0) return TEXTS.queueDone
  const pulled =
    skipped === 0
      ? 'Fim da fila por aqui.'
      : skipped === 1
        ? 'Fim da fila por agora. Ficou 1 que você pulou: manda /revisar para ver de novo.'
        : `Fim da fila por agora. Ficaram ${String(skipped)} que você pulou: manda /revisar para ver de novo.`
  return pulled + appOnlyText(appOnly)
}

/** /revisar sem nada que o bot possa mostrar. */
export function reviewEmptyText(appOnly: number): string {
  return appOnly === 0 ? TEXTS.emptyQueue : `Nada para revisar por aqui.${appOnlyText(appOnly)}`
}

export interface BalanceLine {
  name: string
  isCard: boolean
  balanceCents: Cents
}

export function balancesText(lines: readonly BalanceLine[], totalCents: Cents): string {
  if (lines.length === 0) return TEXTS.noAccounts
  const rows = lines.map((l) =>
    l.isCard && l.balanceCents < 0
      ? `${l.name}: ${money(-l.balanceCents)} em aberto no cartão`
      : `${l.name}: ${money(l.balanceCents)}`,
  )
  return ['Saldos de agora', ...rows, `Total: ${money(totalCents)}`].join('\n')
}

export function monthText(
  summary: MonthSummary,
  today: LocalDate,
  categoryName: (id: string) => string,
): string {
  const month = monthName(summary.month)
  const title = `${month.charAt(0).toUpperCase()}${month.slice(1)} até o dia ${String(Number(today.slice(8, 10)))}`
  if (summary.spentCents === 0 && summary.incomeCents === 0) {
    return `${title}: nada lançado ainda. Manda um gasto assim: ${EXAMPLE}`
  }
  const lines = [
    title,
    `Gastos: ${money(summary.spentCents)}`,
    `Receitas: ${money(summary.incomeCents)}`,
    `Resultado: ${signedMoney(summary.resultCents)}`,
  ]
  if (summary.topCategories.length > 0) {
    lines.push(
      `Onde mais foi: ${joinList(summary.topCategories.map((c) => `${categoryName(c.categoryId)} ${money(c.spentCents)}`))}`,
    )
  }
  if (summary.uncategorizedCents > 0) {
    lines.push(
      `Sem categoria: ${money(summary.uncategorizedCents)}. Manda /revisar para organizar.`,
    )
  }
  for (const b of summary.budgetAlerts) {
    const name = categoryName(b.categoryId)
    lines.push(
      b.level === 'over'
        ? `Teto de ${name} passou: ${money(b.spentCents)} de ${money(b.plannedCents)}`
        : `Teto de ${name} em ${String(b.percent)}%: ${money(b.spentCents)} de ${money(b.plannedCents)}`,
    )
  }
  return lines.join('\n')
}

/** Botões do desejo recém-guardado (ADR 0026). */
export function wishSavedKeyboard(wishId: string): InlineKeyboard {
  return {
    inline_keyboard: [
      [
        { text: 'Ver se cabe', callback_data: encodeWishCallback({ action: 'v', wishId }) },
        { text: 'Desfazer', callback_data: encodeWishCallback({ action: 'u', wishId }) },
      ],
    ],
  }
}

/** Botões do lembrete da Preguiça. */
const wishButton = (wishId: string, text: string, action: 'q' | 'g' | 'c') => ({
  text,
  callback_data: encodeWishCallback({ action, wishId }),
})

export function wishReminderKeyboard(wishId: string): InlineKeyboard {
  return {
    inline_keyboard: [
      [
        wishButton(wishId, 'Ainda quero', 'q'),
        wishButton(wishId, 'Desisti', 'g'),
        wishButton(wishId, 'Comprei', 'c'),
      ],
    ],
  }
}

/** Depois do "Ainda quero": o desejo segue aberto, e a decisão fica à mão. */
export function wishDecideKeyboard(wishId: string): InlineKeyboard {
  return {
    inline_keyboard: [[wishButton(wishId, 'Desisti', 'g'), wishButton(wishId, 'Comprei', 'c')]],
  }
}
