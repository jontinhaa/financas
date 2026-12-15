/**
 * Normalização de descrições de extrato, usada no hash de importação e nas
 * regras de categoria que aprendem (ADR 0014).
 */

/** Minúsculas, sem acento, só letras e números, separados por um espaço. */
export function normalizeText(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}

/**
 * Prefixos que dizem o tipo da operação, não quem recebeu. "Pix enviado
 * Padaria Sol" e "Compra no débito Padaria Sol" são a mesma padaria. A ordem
 * importa: o mais longo vem antes ("pix enviado" antes de "pix").
 */
const OPERATION_PREFIXES = [
  'pix enviado',
  'pix recebido',
  'pix transf',
  'pix qrs',
  'pix',
  'transferencia enviada',
  'transferencia recebida',
  'transferencia',
  'ted enviada',
  'ted recebida',
  'ted',
  'doc',
  'compra no debito',
  'compra debito',
  'compra cartao',
  'compra',
  'pagamento de boleto',
  'pagamento efetuado',
  'pagamento',
  'pgto',
  'pag',
  'debito automatico',
  'deb aut',
  'debito',
  'credito',
  // Inter: 'Pix enviado: "Cp :18236120-Fulano"'.
  'cp',
].map((p) => p.split(' '))

/** Quantas palavras a chave guarda: o nome do lugar, sem a cidade e o país. */
const RULE_KEY_WORDS = 3
export const RULE_PATTERN_MIN_LENGTH = 2
export const RULE_PATTERN_MAX_LENGTH = 60

/**
 * Palavras que identificam a operação: sem números (datas, códigos e finais
 * de cartão somem) e sem letra solta ("S A" de razão social).
 */
function significantWords(description: string): string[] {
  return normalizeText(description)
    .split(' ')
    .filter((w) => w.length >= 2 && !/\d/.test(w))
}

function stripPrefixes(words: string[]): string[] {
  let rest = words
  for (;;) {
    const prefix = OPERATION_PREFIXES.find(
      (p) => p.length <= rest.length && p.every((w, i) => rest[i] === w),
    )
    if (prefix === undefined) return rest
    rest = rest.slice(prefix.length)
  }
}

/** As palavras do "quem", inteiras, sem os prefixos da operação. */
export function operationWords(description: string): string[] {
  return stripPrefixes(significantWords(description))
}

/**
 * Chave de regra de uma descrição: o "quem" da operação. "PIX ENVIADO
 * 05/11 Padaria Sol Nascente Belem BR" vira "padaria sol nascente". Devolve
 * null quando não sobra nada que identifique o lugar (só "Pix enviado 123").
 */
export function ruleKeyOf(description: string): string | null {
  const words = stripPrefixes(significantWords(description))
  const key = words.slice(0, RULE_KEY_WORDS).join(' ').slice(0, RULE_PATTERN_MAX_LENGTH).trim()
  return key.length >= RULE_PATTERN_MIN_LENGTH ? key : null
}

/**
 * Texto em que as regras procuram o padrão: as mesmas palavras da chave, com
 * espaço nas pontas, para casar palavra inteira (" sol " não casa "solar").
 */
export function ruleHaystack(description: string): string {
  return ` ${significantWords(description).join(' ')} `
}
