/**
 * Normalização da lupa (ADR 0037): o mesmo texto do jeito que o Jhonatan fala
 * e do jeito que o catálogo escreve tem de virar as mesmas raízes.
 *
 * Passos: minúsculas, sem acento, sem pontuação, sem stopwords e com um radical
 * simples, de modo que "gastão", "gastei" e "gastos" viram "gast". Não é um
 * stemmer completo do português (como o RSLP): é só o bastante para as cerca de
 * 50 telas do catálogo, e cada regra tem teste.
 */

/** Minúsculas, sem acento, sem pontuação e com espaços simples. */
export function normalizeLensText(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

/**
 * Palavras que aparecem em quase toda pergunta e não dizem qual tela é.
 * "mais", "quanto" e "qual" saem porque estão em quase todos os exemplos;
 * "sem", "onde", "dia" e "mes" ficam porque ajudam a escolher a tela.
 */
const STOPWORDS: ReadonlySet<string> = new Set([
  'a',
  'e',
  'o',
  'as',
  'os',
  'um',
  'uma',
  'uns',
  'umas',
  'de',
  'da',
  'do',
  'das',
  'dos',
  'd',
  'em',
  'no',
  'na',
  'nos',
  'nas',
  'num',
  'numa',
  'por',
  'pelo',
  'pela',
  'pelos',
  'pelas',
  'pra',
  'pro',
  'pras',
  'pros',
  'para',
  'com',
  'ao',
  'aos',
  'ou',
  'que',
  'q',
  'qual',
  'quais',
  'quanto',
  'quanta',
  'quantos',
  'quantas',
  'eu',
  'me',
  'mim',
  'meu',
  'minha',
  'meus',
  'minhas',
  'mo',
  'tu',
  'te',
  'voce',
  'vc',
  'ce',
  'isso',
  'isto',
  'esse',
  'essa',
  'esses',
  'essas',
  'este',
  'esta',
  'estes',
  'estas',
  'aquele',
  'aquela',
  'nesse',
  'nessa',
  'neste',
  'nesta',
  'foi',
  'fui',
  'eh',
  'ser',
  'sou',
  'era',
  'ta',
  'to',
  'tah',
  'tao',
  'estou',
  'ja',
  'mais',
  'muito',
  'muita',
  'como',
  'se',
  'ai',
  'la',
  'aqui',
  'ver',
  'vejo',
  'veja',
  'mostra',
  'mostrar',
  'mostre',
  'mostrando',
  'quero',
  'queria',
  'gostaria',
  'dar',
  'pode',
  'podia',
  'consigo',
  'tem',
  'tenho',
  'grafico',
  'graficos',
  'tela',
  'telas',
  'app',
  'aplicativo',
  'fin4n',
  'lupa',
  'ate',
  'so',
  'sobre',
  'tipo',
  'ne',
  'entao',
  'saber',
  'sei',
  'favor',
  'porfavor',
  'pfv',
  'pf',
  'ola',
  'oi',
  'hein',
  'mano',
])

/**
 * Sufixos cortados, do mais longo ao mais curto. Só corta se sobrarem pelo
 * menos 3 letras, para "mes", "dia" e "pix" ficarem como estão.
 */
const SUFFIXES: readonly string[] = [
  'amente',
  'mente',
  'aveis',
  'iveis',
  'acoes',
  'icoes',
  'acao',
  'icao',
  'ando',
  'endo',
  'indo',
  'aram',
  'eram',
  'iram',
  'avam',
  'ares',
  'eres',
  'avel',
  'ivel',
  'ados',
  'adas',
  'idos',
  'idas',
  'asse',
  'aste',
  'ado',
  'ada',
  'ido',
  'ida',
  'ava',
  'oes',
  'aes',
  'ais',
  'eis',
  'ar',
  'er',
  'ir',
  'ei',
  'ou',
  'eu',
  'iu',
  'ao',
  'os',
  'as',
  'es',
  'o',
  'a',
  'e',
  's',
]

const MIN_STEM = 3
/** Sufixo de 3 letras ou mais só sai se sobrarem 4: "comida" não vira "com". */
const MIN_STEM_LONG_SUFFIX = 4
/** Plural de palavra em -ar/-er: "lugares" tem de dar a raiz de "lugar". */
const PLURAL_OF_SHORT = new Set(['ares', 'eres'])

/** Radical simples de uma palavra já normalizada. */
export function lensStem(word: string): string {
  if (/\d/.test(word)) return word
  for (const suffix of SUFFIXES) {
    const min = suffix.length >= 3 && !PLURAL_OF_SHORT.has(suffix) ? MIN_STEM_LONG_SUFFIX : MIN_STEM
    if (word.length - suffix.length >= min && word.endsWith(suffix)) {
      return word.slice(0, -suffix.length)
    }
  }
  return word
}

export function isStopword(word: string): boolean {
  return STOPWORDS.has(word)
}

/** Palavras normalizadas, sem as stopwords, na ordem em que aparecem. */
export function lensWords(text: string): string[] {
  const out: string[] = []
  for (const word of normalizeLensText(text).split(' ')) {
    if (word === '' || STOPWORDS.has(word)) continue
    out.push(word)
  }
  return out
}

/** Raízes da frase, sem stopwords. */
export function lensStems(text: string): string[] {
  return lensWords(text).map(lensStem)
}
