/**
 * A política de senha existe em dois lugares: no Auth (supabase/config.jsonc),
 * que decide, e no core, que avisa a pessoa antes de enviar. Este teste quebra
 * se um mudar sem o outro.
 */
import { PASSWORD_MIN_LENGTH, passwordIssues } from '@financas/core'
import { describe, expect, it } from 'vitest'

import config from '../../../../../../supabase/config.jsonc?raw'

function setting(name: string): string {
  const match = new RegExp(`"${name}"\\s*:\\s*("[^"]*"|\\d+)`).exec(config)
  if (match?.[1] === undefined) throw new Error(`${name} não encontrado no config.jsonc`)
  return match[1].replaceAll('"', '')
}

describe('política de senha = configuração do Auth', () => {
  it('mesmo tamanho mínimo', () => {
    expect(Number(setting('minimum_password_length'))).toBe(PASSWORD_MIN_LENGTH)
  })

  it('mesmos tipos de caractere exigidos', () => {
    // O core só sabe cobrar minúscula, maiúscula e dígito. Se o Auth passar a
    // exigir símbolo, o core precisa aprender antes.
    expect(setting('password_requirements')).toBe('lower_upper_letters_digits')
    expect(passwordIssues('senhasemmaiuscula1')).toContain('missing_uppercase')
    expect(passwordIssues('SENHASEMMINUSCULA1')).toContain('missing_lowercase')
    expect(passwordIssues('SenhaSemDigitoAqui')).toContain('missing_digit')
  })
})
