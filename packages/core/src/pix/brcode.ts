/**
 * Pix copia-e-cola (BR Code estático), pelo Manual de Padrões para Iniciação
 * do Pix do Banco Central (ADR 0028). Só monta o texto: o app não move
 * dinheiro, não fala com banco e não gera imagem de QR.
 *
 * Formato EMV: cada campo é ID (2 dígitos) + tamanho (2 dígitos) + valor. O
 * último campo é o CRC16-CCITT-FALSE de tudo o que vem antes, "6304" incluído.
 * O valor sai de centavos inteiros (regra 1), sem ponto flutuante.
 */
import { assertCents, type Cents } from '../money.ts'

export const PIX_KEY_TYPES = ['cpf', 'cnpj', 'phone', 'email', 'evp'] as const
export type PixKeyType = (typeof PIX_KEY_TYPES)[number]

export interface PixKey {
  type: PixKeyType
  /** Já normalizada por `normalizePixKey`. */
  value: string
}

/** Limites do manual: nome do recebedor (59) e cidade (60). */
export const PIX_NAME_MAX = 25
export const PIX_CITY_MAX = 15
/** O campo 26 tem no máximo 99: 18 do GUI + 4 do cabeçalho da chave. */
export const PIX_KEY_MAX = 77
/** O campo 54 tem no máximo 13 caracteres: "9999999999.99". */
export const PIX_MAX_AMOUNT_CENTS: Cents = 999_999_999_999

const GUI = 'br.gov.bcb.pix'
/** Sem identificador de transação: o manual pede "***" no Pix estático. */
const NO_TXID = '***'

export interface PixCopyPasteInput {
  key: PixKey
  name: string
  city: string
  /** Sem valor, quem paga digita. */
  amountCents?: Cents
}

/**
 * Deixa o texto no alfabeto do BR Code: sem acento, só ASCII imprimível e
 * espaços simples. "Belém" vira "Belem"; emoji some.
 */
export function normalizePixText(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[^\x20-\x7E]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

/** "40.00" a partir de 4000 centavos. */
export function formatPixAmount(cents: Cents): string {
  assertCents(cents)
  if (cents <= 0 || cents > PIX_MAX_AMOUNT_CENTS) {
    throw new RangeError('O valor do Pix precisa ficar entre R$ 0,01 e R$ 9.999.999.999,99.')
  }
  const reais = Math.trunc(cents / 100)
  const rest = cents % 100
  return `${String(reais)}.${String(rest).padStart(2, '0')}`
}

function field(id: string, value: string): string {
  if (value.length > 99) throw new RangeError(`O campo ${id} do Pix passou de 99 caracteres.`)
  return `${id}${String(value.length).padStart(2, '0')}${value}`
}

/** CRC16-CCITT-FALSE (polinômio 0x1021, início 0xFFFF), em hexadecimal maiúsculo. */
export function brCodeCrc16(text: string): string {
  let crc = 0xffff
  for (let i = 0; i < text.length; i++) {
    crc ^= text.charCodeAt(i) << 8
    for (let bit = 0; bit < 8; bit++) {
      crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0')
}

function checkedText(text: string, max: number, label: string): string {
  const clean = normalizePixText(text)
  if (clean.length === 0 || clean.length > max) {
    throw new RangeError(`${label} do Pix precisa ter de 1 a ${String(max)} caracteres.`)
  }
  return clean
}

/** Monta o Pix copia-e-cola. Lança erro se algum campo sair do padrão. */
export function buildPixCopyPaste(input: PixCopyPasteInput): string {
  const key = normalizePixKey(input.key.type, input.key.value)
  if (key?.value !== input.key.value) throw new RangeError('Chave Pix inválida.')
  const name = checkedText(input.name, PIX_NAME_MAX, 'O nome')
  const city = checkedText(input.city, PIX_CITY_MAX, 'A cidade')

  const body =
    field('00', '01') +
    field('26', field('00', GUI) + field('01', key.value)) +
    field('52', '0000') +
    field('53', '986') +
    (input.amountCents === undefined ? '' : field('54', formatPixAmount(input.amountCents))) +
    field('58', 'BR') +
    field('59', name) +
    field('60', city) +
    field('62', field('05', NO_TXID)) +
    '6304'
  return body + brCodeCrc16(body)
}

/**
 * Lê os campos de primeiro nível de um BR Code e confere o CRC. Devolve
 * `null` se o texto estiver cortado, malformado ou com CRC errado.
 */
export function readBrCode(code: string): Map<string, string> | null {
  const fields = new Map<string, string>()
  let at = 0
  while (at < code.length) {
    const id = code.slice(at, at + 2)
    const size = Number(code.slice(at + 2, at + 4))
    if (!/^\d{2}$/.test(id) || !/^\d{2}$/.test(code.slice(at + 2, at + 4))) return null
    const value = code.slice(at + 4, at + 4 + size)
    if (value.length !== size) return null
    fields.set(id, value)
    at += 4 + size
    if (id === '63') break
  }
  const crc = fields.get('63')
  if (at !== code.length || crc?.length !== 4) return null
  return brCodeCrc16(code.slice(0, -4)) === crc ? fields : null
}

function digitsOf(text: string): string {
  return text.replace(/\D/g, '')
}

/** Dígito verificador do CPF. */
export function isValidCpf(cpf: string): boolean {
  if (!/^\d{11}$/.test(cpf) || /^(\d)\1{10}$/.test(cpf)) return false
  const digit = (size: number): number => {
    let sum = 0
    for (let i = 0; i < size; i++) sum += Number(cpf[i]) * (size + 1 - i)
    const rest = (sum * 10) % 11
    return rest === 10 ? 0 : rest
  }
  return digit(9) === Number(cpf[9]) && digit(10) === Number(cpf[10])
}

/**
 * Dígito verificador do CNPJ, numérico ou alfanumérico (Receita, 2026): cada
 * caractere vale o código ASCII menos 48, então "0".."9" continuam iguais.
 */
export function isValidCnpj(cnpj: string): boolean {
  if (!/^[0-9A-Z]{12}\d{2}$/.test(cnpj) || /^(\d)\1{13}$/.test(cnpj)) return false
  const digit = (size: number): number => {
    let sum = 0
    let weight = size - 7
    for (let i = 0; i < size; i++) {
      sum += (cnpj.charCodeAt(i) - 48) * weight
      weight = weight === 2 ? 9 : weight - 1
    }
    const rest = sum % 11
    return rest < 2 ? 0 : 11 - rest
  }
  return digit(12) === Number(cnpj[12]) && digit(13) === Number(cnpj[13])
}

const EMAIL = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

/**
 * Normaliza a chave no formato do DICT: CPF e CNPJ sem pontuação, celular
 * como +55DDDNÚMERO, e-mail e chave aleatória em minúsculas. A pessoa escolhe
 * o tipo: adivinhar confunde CPF com celular de 11 dígitos.
 */
export function normalizePixKey(type: PixKeyType, input: string): PixKey | null {
  const text = input.trim()
  switch (type) {
    case 'cpf': {
      const value = digitsOf(text)
      return isValidCpf(value) ? { type, value } : null
    }
    case 'cnpj': {
      const value = text.toUpperCase().replace(/[^0-9A-Z]/g, '')
      return isValidCnpj(value) ? { type, value } : null
    }
    case 'phone': {
      const digits = digitsOf(text)
      const national = digits.length === 13 && digits.startsWith('55') ? digits.slice(2) : digits
      return /^[1-9]{2}9\d{8}$/.test(national) ? { type, value: `+55${national}` } : null
    }
    case 'email': {
      const value = text.toLowerCase()
      return value.length <= PIX_KEY_MAX && EMAIL.test(value) ? { type, value } : null
    }
    case 'evp': {
      const value = text.toLowerCase()
      return UUID.test(value) ? { type, value } : null
    }
  }
}

/**
 * O tipo de uma chave já normalizada, para mostrar e conferir de novo o que
 * veio do banco. Celular tem "+", e-mail tem "@", e o resto não se confunde.
 */
export function pixKeyTypeOf(value: string): PixKeyType | null {
  for (const type of PIX_KEY_TYPES) {
    if (normalizePixKey(type, value)?.value === value) return type
  }
  return null
}
