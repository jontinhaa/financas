/**
 * Conversa miúda do Financin (ADR 0021): "oi", "o que você faz?", "valeu".
 * Resolvido no aparelho, sem IA e sem gastar a cota do dia: não é lançamento
 * nem pergunta sobre dinheiro, então nem passa pelo parser de frase.
 */
import { normalizeText } from '../import/normalize.ts'

export type SmallTalk = 'greeting' | 'help' | 'thanks'

const GREETINGS = new Set(['oi', 'oie', 'ola', 'eai', 'eae', 'opa', 'salve', 'hey', 'alo'])
const GREETING_PHRASES = ['bom dia', 'boa tarde', 'boa noite', 'e ai', 'tudo bem', 'tudo bom']
const THANKS = new Set([
  'obrigado',
  'obrigada',
  'valeu',
  'vlw',
  'brigado',
  'brigada',
  'tmj',
  'show',
])
const HELP_WORDS = new Set(['ajuda', 'help', 'socorro', 'comandos', 'exemplos'])
const HELP_PHRASES = [
  'o que voce faz',
  'o que voce sabe',
  'o que da pra',
  'o que posso perguntar',
  'o que eu posso',
  'como funciona',
  'como te uso',
  'como usar',
  'quem e voce',
  'quem e vc',
  'o que vc faz',
  'o que vc sabe',
]

/** Frase curta: conversa miúda tem poucas palavras; o resto segue o caminho normal. */
const MAX_WORDS = 6

export function smallTalkOf(text: string): SmallTalk | null {
  const normalized = normalizeText(text)
  const words = normalized.split(' ').filter((w) => w !== '')
  if (words.length === 0 || words.length > MAX_WORDS) return null
  // Número na frase é lançamento ("show 150 ingresso") ou pergunta com valor.
  if (words.some((w) => /\d/.test(w))) return null
  const padded = ` ${words.join(' ')} `
  if (words.some((w) => HELP_WORDS.has(w)) || HELP_PHRASES.some((p) => padded.includes(` ${p} `)))
    return 'help'
  if (words.every((w) => THANKS.has(w) || w === 'muito' || w === 'mto')) return 'thanks'
  if (THANKS.has(words[0] ?? '') && words.length <= 3) return 'thanks'
  if (GREETINGS.has(words[0] ?? '') || GREETING_PHRASES.some((p) => padded.startsWith(` ${p} `)))
    return 'greeting'
  return null
}
