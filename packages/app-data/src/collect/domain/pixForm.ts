/**
 * Formulário da chave Pix (ADR 0028). A conferência é a do core: a chave sai
 * normalizada como o DICT guarda, e o nome e a cidade sem acento, nos limites
 * do BR Code. O banco confere de novo o tamanho e o alfabeto.
 */
import {
  normalizePixKey,
  normalizePixText,
  PIX_CITY_MAX,
  PIX_NAME_MAX,
  type PixKeyType,
} from '@financas/core'

import type { PixProfile } from '../../ledger/domain/types.ts'

/** Na ordem em que aparecem: as que mostram menos de você primeiro. */
export const PIX_KEY_OPTIONS: readonly { type: PixKeyType; label: string; hint: string }[] = [
  {
    type: 'evp',
    label: 'Chave aleatória',
    hint: 'Como aparece no app do banco, com os tracinhos.',
  },
  { type: 'email', label: 'E-mail', hint: 'O e-mail cadastrado como chave no banco.' },
  { type: 'phone', label: 'Celular', hint: 'Com DDD, como (91) 98888-7777.' },
  { type: 'cpf', label: 'CPF', hint: 'Só os números ou com pontos e traço.' },
  { type: 'cnpj', label: 'CNPJ', hint: 'Com ou sem pontuação.' },
]

export interface PixFormInput {
  type: PixKeyType
  key: string
  name: string
  city: string
}

export type PixFormErrors = Partial<Record<'key' | 'name' | 'city', string>>

export const PIX_FORM_TEXTS = {
  key: 'Essa chave não parece um CPF, CNPJ, e-mail, celular (+55) ou chave aleatória. Confira o tipo e tente outra vez.',
  name: `Escreva o nome que aparece no Pix, com até ${String(PIX_NAME_MAX)} letras (sem acento também vale).`,
  city: `Escreva a cidade com até ${String(PIX_CITY_MAX)} letras, como Belem.`,
} as const

export function checkPixForm(
  input: PixFormInput,
): { ok: true; profile: PixProfile } | { ok: false; errors: PixFormErrors } {
  const errors: PixFormErrors = {}
  const key = normalizePixKey(input.type, input.key)
  if (key === null) errors.key = PIX_FORM_TEXTS.key
  const name = normalizePixText(input.name)
  if (name.length === 0 || name.length > PIX_NAME_MAX) errors.name = PIX_FORM_TEXTS.name
  const city = normalizePixText(input.city)
  if (city.length === 0 || city.length > PIX_CITY_MAX) errors.city = PIX_FORM_TEXTS.city
  if (key === null || errors.name !== undefined || errors.city !== undefined) {
    return { ok: false, errors }
  }
  return { ok: true, profile: { key: key.value, name, city } }
}
