/**
 * O aviso de compra que o banco manda para o celular (ADR 0050). Regras simples e
 * iguais para todo banco: cada um muda a frase quando quer, então o que não ficar
 * claro volta como `null` e ninguém lança nada por palpite.
 */
import { MAX_AMOUNT_CENTS } from '../ledger/transaction.ts'
import type { Cents } from '../money.ts'

export interface BankNotice {
  kind: 'expense' | 'income'
  cents: Cents
  /** Loja ou pessoa, como o banco escreveu; '' quando o aviso não diz. */
  who: string
  /** Compra no cartão de crédito. O débito e o Pix saem da conta. */
  credit: boolean
  /** O aviso fala em Pix: dinheiro para uma pessoa não é "compra". */
  pix?: true
  /** Em quantas vezes, quando o aviso diz; `cents` é sempre o total. */
  installments?: number
}

const MONEY = /R\$\s?(\d{1,3}(?:\.\d{3})+|\d+)(?:,(\d{2}))?/u

/** Não passou, voltou ou ainda vai acontecer. O nome da loja e o "se não reconhece" não contam. */
const DID_NOT_HAPPEN =
  /\b(?:desfeit|revertid|negad|recusad|reprovad|rejeitad|bloquead|suspens|falhou|inv[áa]lid|insuficiente|sem (?:saldo|limite)|excede|ultrapass|n[ãa]o (?:foi |p[ôo]de ser )?(?:aprovad|autoriz|realizad|conclu|efetuad|passou|processad)|cancelad|estornad|devolvid|expirad|agendad|programad|em an[áa]lise|tentativa)/iu

/** O banco diz com todas as letras que passou. */
const HAPPENED =
  /\b(?:aprovad|autorizad|realizad|efetuad|confirmad|conclu[íi]d|com sucesso|recebid|voc[êe] (?:pagou|gastou|enviou|transferiu|comprou|recebeu)|pix enviad)/iu

/**
 * Propaganda, fatura e cobrança: só até dizer o valor e onde foi. Depois disso o banco
 * costuma pôr o limite que sobrou ou o cashback, e a compra continua sendo compra.
 */
const ANOTHER_SUBJECT =
  /\b(?:estorn|devolu[çc]|agendamento|limite|fatura|boleto dispon|vence|vencimento|empr[ée]stimo|oferta|aproveite|cashback|ganhe|cupom|promo(?:\b|[çc])|desconto|parcele|simule|contrate|invista|investimento|cobran[çc]a|pediu|solicit|lembrete)/iu
/** Onde a frase da compra vira o nome da loja ou outra frase. */
const SUBJECT_ENDS = /\b(?:em|na loja|no estabelecimento)\s|[.;!\n,(]\s/iu
/** "Pagamento de R$ 500 para a sua fatura". */
const NOT_A_PLACE = /^(?:a |o |sua |seu )*(?:fatura|empr[ée]stimo|boleto)\b/iu

/** "em 3x", "3x de R$ 100", "em 3 vezes". */
const PARCELS = /\b(\d{1,2})\s?(?:x\b|vezes\b|parcelas\b)(\s+de\s+R\$)?/iu
const MAX_PARCELS = 99

const INCOME = /\b(?:recebeu|recebid[oa]|caiu na (?:sua )?conta|dep[óo]sito|entrou)\b/iu
const EXPENSE =
  /\b(?:compra|pagamento|pagou|pago|enviou|enviad[oa]|transferiu|transfer[êe]ncia (?:enviada|realizada)|pix (?:enviado|realizado)|d[ée]bito|saque|gastou)\b/iu

/** Onde começa o nome: "em MERCADO", "para Fulano", "de Fulano". */
const WHERE_EXPENSE = /\b(?:em|no estabelecimento|na loja|para|a favor de)\s+(?!\d)(.+)$/iu
const WHERE_INCOME = /\b(?:de|por)\s+(.+)$/iu
/** Onde acaba: data, hora, cartão, conta, outra frase. */
const WHERE_ENDS =
  /\s*(?:[.;!\n(]|,|\s[-–|]\s|\s(?:no|na|com o|para o|pelo|do seu|em seu|usando)\s(?:cart[ãa]o|conta|cr[ée]dito|d[ée]bito|dia|valor|pix)|\s(?:em|às|as|dia)\s\d|\s\d{2}\/\d{2}|\s(?:foi|com sucesso|aprovad|realizad)|\sfinal\s\d).*$/isu

const centsOf = (match: RegExpExecArray): Cents =>
  Number((match[1] ?? '').replaceAll('.', '')) * 100 + Number(match[2] ?? '0')

const clean = (text: string) =>
  text
    .replace(WHERE_ENDS, '')
    .replace(/["“”*]/gu, '')
    .replace(/\s+/gu, ' ')
    .trim()
    .slice(0, 80)

/** "Se não foi você", "Não reconhece?", "pode ser cancelada pelo app": conselho, não notícia. */
const ADVICE =
  /^\s*(?:se|caso|para|n[ãa]o (?:foi voc|reconhec|é voc))\b|\b(?:pode|poder[áa]) (?:ser|cancelar|contestar|bloquear)\b/iu

/** Sem os conselhos. A frase que traz o valor é a notícia, mesmo começando por "Se foi você". */
function withoutAdvice(text: string): string {
  const sentences = text.split(/(?<=[.;!?\n])\s+/u)
  const news = sentences.findIndex((sentence) => MONEY.test(sentence))
  return sentences
    .filter((sentence, i) => i === 0 || i === news || !ADVICE.test(sentence))
    .join(' ')
}

/**
 * Sem o nome da loja, que pode ser "SUSPENSAO CAR" ou "TV PROGRAMADORA". O nome vem com
 * maiúscula, e o banco escreve o que houve em minúscula. Num aviso todo em maiúsculas não
 * dá para separar: vale tudo, e na dúvida ele não vira lançamento.
 */
function withoutNames(told: string): string {
  if (!/\p{Ll}{3}/u.test(told)) return told
  return told.replace(
    /(\b(?:em|na loja|no estabelecimento|para|a favor de|de)\s+)(\p{Lu}[^.;!?\n,(]*)/gu,
    (_, before: string, name: string) => before + lowerOnly(name),
  )
}

export function parseBankNotice(title: string, text: string): BankNotice | null {
  const all = `${title}. ${text}`.replace(/\u00a0/gu, ' ')
  const wallet = walletNotice(title, text)
  // Na carteira, o título é a loja; uma palavra só ("Recusada") é o banco falando.
  const told = withoutAdvice(text.replace(/\u00a0/gu, ' '))
  const said = withoutNames(told)
  const heading = wallet !== null && /\s/u.test(title.trim()) ? lowerOnly(title) : title
  if (DID_NOT_HAPPEN.test(`${heading}. ${said}`)) return null
  // "em PADARIA SOL NEGADA": é o nome ou é a notícia? Só vale como nome se o banco disse que passou.
  if (!HAPPENED.test(`${heading}. ${said}`) && DID_NOT_HAPPEN.test(told)) return null
  // Com mais de um valor (compra e saldo que sobrou), o da compra vem antes.
  const first = MONEY.exec(all)
  if (first === null) return null
  const after = all.slice(first.index + first[0].length)
  const before = all.slice(0, first.index)
  const parcels = parcelsOf(before, after)
  const cents = centsOf(first) * (parcels?.perParcel === true ? parcels.count : 1)
  if (cents <= 0 || cents > MAX_AMOUNT_CENTS) return null
  const split = parcels === null ? {} : { installments: parcels.count }

  // Na carteira o título é o nome da loja, que pode ser "Oferta Certa".
  const subject = (wallet === null ? before : '') + (after.split(SUBJECT_ENDS)[0] ?? '')
  if (ANOTHER_SUBJECT.test(subject)) return null
  if (wallet !== null)
    return { kind: 'expense', cents, who: wallet, credit: !/d[ée]bito/iu.test(all), ...split }

  // "Maria recebeu seu Pix" é dinheiro que saiu, mas a frase não diz de onde: fica de fora.
  if (/recebeu (?:o )?seu/iu.test(all)) return null
  const income = INCOME.test(all)
  if (!income && !EXPENSE.test(all)) return null
  const where = (income ? WHERE_INCOME : WHERE_EXPENSE).exec(after)
  const who =
    where?.[1] ??
    (income ? null : /\b(?:em|para)\s+(.+?)\s+(?:no valor de|de)\s*$/iu.exec(before)?.[1]) ??
    ''
  if (NOT_A_PLACE.test(who)) return null
  return {
    kind: income ? 'income' : 'expense',
    cents,
    who: clean(who),
    credit: !income && /cr[ée]dito|cart[ãa]o/iu.test(all) && !/d[ée]bito|pix/iu.test(all),
    ...(/\bpix\b/iu.test(`${heading}. ${said}`) && { pix: true as const }),
    ...(!income && split),
  }
}

const lowerOnly = (text: string) =>
  text
    .split(/\s+/u)
    .filter((word) => /^\p{Ll}/u.test(word))
    .join(' ')

/** O número de vezes, só perto do valor: o resto do aviso pode oferecer parcelar. */
function parcelsOf(before: string, after: string): { count: number; perParcel: boolean } | null {
  const ahead = PARCELS.exec(after.split(/[.;!\n]\s/u)[0] ?? '')
  // "em 3x de R$ 100", "3x R$ 100": o valor lido é o da parcela.
  const behind = /\b(\d{1,2})\s?(?:x|vezes|parcelas)(?:\s+de)?\s*$/iu.exec(before)
  // "em 3x no valor de R$ 300": aí é o total.
  const total = /\b(\d{1,2})\s?(?:x|vezes|parcelas)\b[^.;!\n]*\bvalor (?:total )?de\s*$/iu.exec(
    before,
  )
  const count = Number((behind ?? ahead ?? total)?.[1] ?? 0)
  return count < 2 || count > MAX_PARCELS ? null : { count, perParcel: behind !== null }
}

/** Carteira do celular: a loja no título e só o valor com o cartão no texto. */
function walletNotice(title: string, text: string): string | null {
  if (!/^\s*R\$\s?[\d.,]+\s+(?:com|with|•|·|-|no)\s*\S+/iu.test(text)) return null
  if (INCOME.test(title) || EXPENSE.test(title)) return null
  const who = clean(title)
  return who === '' ? null : who
}

export interface KnownEntry {
  amountCents: Cents
  occurredOn: string
}

export interface NoticeToMatch {
  kind: 'expense' | 'income'
  cents: Cents
  on: string
  /** Em quantas vezes: o lançado é a primeira parcela. */
  installments?: number
}

const MATCH_DAYS = 2 * 86_400_000

/**
 * Os avisos que ainda não têm lançamento: mesmo valor, mesmo sentido e até dois dias de
 * distância. Cada lançamento dá baixa em um só: duas passagens iguais no mesmo dia são
 * duas compras. `settled` são os avisos já lançados daqui, que escolhem primeiro. Entre os
 * outros, o par de dias mais próximos escolhe antes, e não o aviso que chegou antes.
 */
export function waitingNotices<T extends NoticeToMatch>(
  notices: readonly T[],
  entries: readonly KnownEntry[],
  settled: readonly NoticeToMatch[] = [],
): T[] {
  const taken = new Set<number>()
  const match = (list: readonly NoticeToMatch[]): Set<number> => {
    const done = new Set<number>()
    const pairs = list.flatMap((notice, i) =>
      entries
        .map((entry, at) => ({
          i,
          at,
          entry,
          gap: Math.abs(Date.parse(entry.occurredOn) - Date.parse(notice.on)),
        }))
        .filter(({ entry, gap }) => gap <= MATCH_DAYS && isAmountOf(notice, entry.amountCents)),
    )
    for (const { i, at } of pairs.sort((a, b) => a.gap - b.gap)) {
      if (done.has(i) || taken.has(at)) continue
      done.add(i)
      taken.add(at)
    }
    return done
  }
  match(settled)
  const posted = match(notices)
  return notices.filter((_, i) => !posted.has(i))
}

export interface TwinCandidate extends NoticeToMatch {
  id: string
  /** Veio da carteira do celular (Google, Samsung), e não do banco. */
  wallet: boolean
  /** A pessoa já disse que esta é outra compra. */
  apart?: boolean
}

const TWIN_DAYS = 86_400_000

/**
 * A mesma compra avisada duas vezes: pelo banco e pela carteira. Mesmo valor e no máximo um
 * dia de distância (a virada da meia-noite). Cada aviso faz par com um só, do dia mais
 * perto. Dois avisos do mesmo lado são duas compras. O par só serve para perguntar.
 */
export function twinNotices(notices: readonly TwinCandidate[]): Map<string, string> {
  const open = notices.filter((n) => n.kind === 'expense' && n.apart !== true)
  const pairs = open
    .filter((n) => n.wallet)
    .flatMap((wallet) =>
      open
        .filter((bank) => !bank.wallet && bank.cents === wallet.cents)
        .map((bank) => ({
          wallet,
          bank,
          gap: Math.abs(Date.parse(bank.on) - Date.parse(wallet.on)),
        })),
    )
    .filter(({ gap }) => gap <= TWIN_DAYS)
    .sort((a, b) => a.gap - b.gap)
  const twins = new Map<string, string>()
  for (const { wallet, bank } of pairs) {
    if (twins.has(wallet.id) || twins.has(bank.id)) continue
    twins.set(wallet.id, bank.id)
    twins.set(bank.id, wallet.id)
  }
  return twins
}

function isAmountOf(notice: NoticeToMatch, amountCents: Cents): boolean {
  if (notice.kind === 'income') return amountCents === notice.cents
  if (amountCents === -notice.cents) return true
  // A primeira parcela leva o centavo que sobra da divisão.
  const { installments } = notice
  if (installments === undefined) return false
  const parcel = Math.floor(notice.cents / installments)
  return -amountCents >= parcel && -amountCents < parcel + installments
}
