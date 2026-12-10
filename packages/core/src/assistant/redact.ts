/**
 * Máscara antes de mandar o texto para a IA (ADR 0009 e 0019). O que a pessoa
 * digita vai como está, então tiramos o que não ajuda a entender um gasto e
 * pode identificar alguém: e-mail, CPF, CNPJ, telefone, cartão e outras
 * sequências longas de dígitos (conta, agência, chave Pix), com ou sem
 * espaço entre os grupos.
 *
 * Valores ("32", "1.234,56", "R$ 1200") e datas ("05/12/2026") continuam: são
 * o que a IA precisa ler.
 */

const EMAIL = /[\p{L}\p{N}._%+-]+@[\p{L}\p{N}.-]+\.[\p{L}]{2,}/gu
/** Chave Pix aleatória e outros identificadores no formato UUID. */
const UUID = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi
/**
 * CPF e CNPJ com pontos, traço, barra ou espaço entre os grupos. As bordas
 * olham só dígitos: "cpf12345678909" também é pego, mas "1.234,56" não.
 */
const CNPJ = /(?<!\d)\d{2}[\s.]?\d{3}[\s.]?\d{3}[\s/]?\d{4}[\s-]?\d{2}(?![\d,])/g
const CPF = /(?<!\d)\d{3}[\s.]?\d{3}[\s.]?\d{3}[\s-]?\d{2}(?![\d,])/g
/** Cartão: 3 ou 4 grupos de 4 dígitos, com espaço, ponto ou traço entre eles. */
const CARD = /(?<!\d)\d{4}(?:[ .-]?\d{4}){2,3}(?!\d)/g
/**
 * Telefone com DDD, do jeito que o celular formata: "(91) 98765-4321",
 * "+55 91 98765 4321" ou "91 98765 4321". O DDD solto (sem parênteses nem +55)
 * só conta com espaços e celular de 9 dígitos, e DDD real nunca termina em 0:
 * assim "pix 30 98888-7777" mantém o valor e esconde só o número.
 */
const PHONE = new RegExp(
  [
    String.raw`(?:\+?55[\s.-]?)?\(\d{2}\)\s?9?\d{4}[\s.-]?\d{4}`,
    String.raw`\+?55[\s.-]?\d{2}[\s.-]?9?\d{4}[\s.-]?\d{4}`,
    String.raw`[1-9][1-9] 9\d{4} \d{4}`,
  ]
    .map((p) => String.raw`(?<![\d.,])${p}(?![\d,])`)
    .join('|'),
  'g',
)
/** Celular sem DDD: "98765-4321" ou "98765 4321". */
const MOBILE = /(?<!\d)9\d{4}[\s-]\d{4}(?!\d)/g
/** 8 ou mais dígitos seguidos, mesmo colados em letras (conta, agência, "pix12345678"). */
const LONG_DIGITS = /(?<!\d)\d{8,}(?!\d)/g

export const REDACTED = '[oculto]'

export function redactForAi(text: string): string {
  return text
    .replace(EMAIL, REDACTED)
    .replace(UUID, REDACTED)
    .replace(CNPJ, REDACTED)
    .replace(CPF, REDACTED)
    .replace(CARD, REDACTED)
    .replace(PHONE, REDACTED)
    .replace(MOBILE, REDACTED)
    .replace(LONG_DIGITS, REDACTED)
}
