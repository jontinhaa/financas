import { describe, expect, it } from 'vitest'

import {
  brCodeCrc16,
  buildPixCopyPaste,
  formatPixAmount,
  isValidCnpj,
  isValidCpf,
  normalizePixKey,
  normalizePixText,
  pixKeyTypeOf,
  PIX_CITY_MAX,
  PIX_NAME_MAX,
  readBrCode,
} from './brcode.ts'

// Exemplo do Manual de Padrões para Iniciação do Pix (Banco Central), com a
// chave aleatória e o recebedor fictícios do próprio manual.
const MANUAL_EXAMPLE =
  '00020126580014br.gov.bcb.pix0136123e4567-e12b-12d1-a456-4266554400005204000053039865802BR5913Fulano de Tal6008BRASILIA62070503***63041D3D'

describe('brCodeCrc16', () => {
  it('bate com o CRC do exemplo do manual do BC', () => {
    const body = MANUAL_EXAMPLE.slice(0, -4)
    expect(brCodeCrc16(body)).toBe('1D3D')
  })

  it('confere o vetor padrão do CRC-16/CCITT-FALSE', () => {
    expect(brCodeCrc16('123456789')).toBe('29B1')
  })
})

describe('buildPixCopyPaste', () => {
  it('monta o mesmo código do exemplo do manual', () => {
    expect(
      buildPixCopyPaste({
        key: { type: 'evp', value: '123e4567-e12b-12d1-a456-426655440000' },
        name: 'Fulano de Tal',
        city: 'BRASILIA',
      }),
    ).toBe(MANUAL_EXAMPLE)
  })

  it('põe o valor em reais com ponto e duas casas, a partir dos centavos', () => {
    const code = buildPixCopyPaste({
      key: { type: 'email', value: 'fulano@exemplo.com' },
      name: 'Fulano de Tal',
      city: 'Belém',
      amountCents: 4000,
    })
    const fields = readBrCode(code)
    expect(fields?.get('54')).toBe('40.00')
    expect(fields?.get('60')).toBe('Belem')
    expect(fields?.get('26')).toBe('0014br.gov.bcb.pix0118fulano@exemplo.com')
    expect(fields?.get('62')).toBe('0503***')
  })

  it('tira acento e caractere fora do padrão do nome e da cidade', () => {
    const code = buildPixCopyPaste({
      key: { type: 'cpf', value: '52998224725' },
      name: 'José Ação',
      city: 'São Paulo',
      amountCents: 1,
    })
    const fields = readBrCode(code)
    expect(fields?.get('59')).toBe('Jose Acao')
    expect(fields?.get('60')).toBe('Sao Paulo')
    expect(fields?.get('54')).toBe('0.01')
  })

  it('recusa valor que não é inteiro positivo em centavos', () => {
    const base = {
      key: { type: 'cpf' as const, value: '52998224725' },
      name: 'Fulano',
      city: 'Belem',
    }
    expect(() => buildPixCopyPaste({ ...base, amountCents: 0 })).toThrow()
    expect(() => buildPixCopyPaste({ ...base, amountCents: 10.5 })).toThrow()
    expect(() => buildPixCopyPaste({ ...base, amountCents: -100 })).toThrow()
    expect(() => buildPixCopyPaste({ ...base, amountCents: 10_000_000_000_00 })).toThrow()
  })

  it('recusa nome ou cidade vazios ou longos demais', () => {
    const key = { type: 'cpf' as const, value: '52998224725' }
    expect(() => buildPixCopyPaste({ key, name: '  ', city: 'Belem' })).toThrow()
    expect(() => buildPixCopyPaste({ key, name: 'a'.repeat(26), city: 'Belem' })).toThrow()
    expect(() => buildPixCopyPaste({ key, name: 'Fulano', city: 'a'.repeat(16) })).toThrow()
  })

  it('o código gerado sempre passa na própria conferência', () => {
    const code = buildPixCopyPaste({
      key: { type: 'phone', value: '+5591988887777' },
      name: 'Maria',
      city: 'Belem',
      amountCents: 123456,
    })
    expect(readBrCode(code)?.get('54')).toBe('1234.56')
  })
})

describe('readBrCode', () => {
  it('recusa código com CRC errado ou cortado', () => {
    expect(readBrCode(MANUAL_EXAMPLE)).not.toBeNull()
    expect(readBrCode(MANUAL_EXAMPLE.replace('1D3D', '1D3E'))).toBeNull()
    expect(readBrCode(MANUAL_EXAMPLE.slice(0, 40))).toBeNull()
  })
})

describe('formatPixAmount', () => {
  it('converte centavos sem ponto flutuante', () => {
    expect(formatPixAmount(4000)).toBe('40.00')
    expect(formatPixAmount(5)).toBe('0.05')
    expect(formatPixAmount(99999999999)).toBe('999999999.99')
  })
})

describe('normalizePixText', () => {
  it('fica só com ASCII imprimível e junta espaços', () => {
    expect(normalizePixText('  Conceição   do Araguaia ')).toBe('Conceicao do Araguaia')
    expect(normalizePixText('Açaí 🍇')).toBe('Acai')
  })

  it('tem os limites do manual', () => {
    expect(PIX_NAME_MAX).toBe(25)
    expect(PIX_CITY_MAX).toBe(15)
  })
})

describe('normalizePixKey', () => {
  it('CPF: só dígitos e dígito verificador certo', () => {
    expect(normalizePixKey('cpf', '529.982.247-25')).toEqual({ type: 'cpf', value: '52998224725' })
    expect(normalizePixKey('cpf', '529.982.247-24')).toBeNull()
    expect(normalizePixKey('cpf', '111.111.111-11')).toBeNull()
  })

  it('CNPJ: numérico e o alfanumérico novo', () => {
    expect(normalizePixKey('cnpj', '11.222.333/0001-81')).toEqual({
      type: 'cnpj',
      value: '11222333000181',
    })
    expect(normalizePixKey('cnpj', '11.222.333/0001-82')).toBeNull()
    expect(normalizePixKey('cnpj', '12.ABC.345/01DE-35')).toEqual({
      type: 'cnpj',
      value: '12ABC34501DE35',
    })
  })

  it('celular: vira +55 com DDD', () => {
    expect(normalizePixKey('phone', '(91) 98888-7777')).toEqual({
      type: 'phone',
      value: '+5591988887777',
    })
    expect(normalizePixKey('phone', '+55 91 98888-7777')).toEqual({
      type: 'phone',
      value: '+5591988887777',
    })
    expect(normalizePixKey('phone', '98888-7777')).toBeNull()
  })

  it('e-mail: minúsculo e com formato de e-mail', () => {
    expect(normalizePixKey('email', ' Fulano@Exemplo.com ')).toEqual({
      type: 'email',
      value: 'fulano@exemplo.com',
    })
    expect(normalizePixKey('email', 'fulano@')).toBeNull()
    expect(normalizePixKey('email', `${'a'.repeat(70)}@exemplo.com`)).toBeNull()
  })

  it('aleatória: UUID minúsculo', () => {
    expect(normalizePixKey('evp', '123E4567-E12B-12D1-A456-426655440000')).toEqual({
      type: 'evp',
      value: '123e4567-e12b-12d1-a456-426655440000',
    })
    expect(normalizePixKey('evp', '123e4567')).toBeNull()
  })
})

describe('isValidCpf e isValidCnpj', () => {
  it('conferem os dígitos verificadores', () => {
    expect(isValidCpf('52998224725')).toBe(true)
    expect(isValidCpf('00000000000')).toBe(false)
    expect(isValidCnpj('11222333000181')).toBe(true)
    expect(isValidCnpj('00000000000000')).toBe(false)
  })
})

describe('pixKeyTypeOf', () => {
  it('reconhece o tipo da chave guardada', () => {
    expect(pixKeyTypeOf('52998224725')).toBe('cpf')
    expect(pixKeyTypeOf('11222333000181')).toBe('cnpj')
    expect(pixKeyTypeOf('+5591988887777')).toBe('phone')
    expect(pixKeyTypeOf('fulano@exemplo.com')).toBe('email')
    expect(pixKeyTypeOf('123e4567-e12b-12d1-a456-426655440000')).toBe('evp')
    expect(pixKeyTypeOf('529.982.247-25')).toBeNull()
    expect(pixKeyTypeOf('qualquer coisa')).toBeNull()
  })
})
