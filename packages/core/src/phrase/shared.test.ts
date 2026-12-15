import { describe, expect, it } from 'vitest'

import { phraseFromSharedText, SHARED_TEXT_MAX_LENGTH } from './shared.ts'

/** Comprovante inventado, no formato comum de Pix: nome, CPF mascarado, data, hora e ID. */
const RECEIPT = [
  'Comprovante de Pix',
  'Pix enviado',
  'R$ 32,00',
  '12/12/2026 - 14:32:05',
  'Destino',
  'Fulana de Tal Exemplo',
  'CPF ***.123.456-**',
  'Banco Exemplo S.A.',
  'ID da transação',
  'E12345678202612121432abcdefghij0',
].join('\n')

describe('phraseFromSharedText', () => {
  it('frase curta com um valor só vai como está', () => {
    expect(phraseFromSharedText('almoço 32 inter')).toEqual({ ok: true, phrase: 'almoço 32 inter' })
    expect(phraseFromSharedText('  mercado   120,50 itau ')).toEqual({
      ok: true,
      phrase: 'mercado 120,50 itau',
    })
  })

  it('comprovante: só o valor marcado com R$, nunca nome, CPF, data ou ID', () => {
    const result = phraseFromSharedText(RECEIPT)
    expect(result).toEqual({ ok: true, phrase: '32,00' })
  })

  it('notificação do banco: o valor marcado', () => {
    expect(
      phraseFromSharedText('Compra aprovada no valor de R$ 1.234,56 em LOJA EXEMPLO às 10:15'),
    ).toEqual({ ok: true, phrase: '1.234,56' })
    expect(phraseFromSharedText('Valor: 89,90\nData: 12/12/2026')).toEqual({
      ok: true,
      phrase: '89,90',
    })
  })

  it('milhar sem centavos não para no meio do número', () => {
    expect(phraseFromSharedText(`${'Pagamento efetuado. '.repeat(7)}Valor: R$ 1.234`)).toEqual({
      ok: true,
      phrase: '1.234',
    })
    expect(phraseFromSharedText(`${'Pagamento efetuado. '.repeat(7)}Total R$ 50.`)).toEqual({
      ok: true,
      phrase: '50',
    })
  })

  it('uma casa decimal e ponto como decimal também valem', () => {
    const long = 'Pagamento efetuado. '.repeat(7)
    expect(phraseFromSharedText(`${long}Valor: R$ 32,5`)).toEqual({ ok: true, phrase: '32,5' })
    expect(phraseFromSharedText(`${long}Total R$ 12.50`)).toEqual({ ok: true, phrase: '12.50' })
    expect(phraseFromSharedText(`${long}Total R$ 1.2345`)).toEqual({
      ok: false,
      reason: 'no_amount',
    })
  })

  it('o mesmo valor repetido conta uma vez', () => {
    expect(phraseFromSharedText(`${RECEIPT}\nTotal R$ 32,00`)).toEqual({
      ok: true,
      phrase: '32,00',
    })
  })

  it('dois valores diferentes: não escolhe, deixa a pessoa escrever', () => {
    expect(phraseFromSharedText(`${RECEIPT}\nTarifa R$ 1,00`)).toEqual({
      ok: false,
      reason: 'many_amounts',
    })
  })

  it('sem valor marcado em texto comprido', () => {
    expect(phraseFromSharedText('ID E1234 em 12/12/2026 às 14:32 para conta 0001 12345-6')).toEqual(
      {
        ok: false,
        reason: 'no_amount',
      },
    )
  })

  it('vazio e só link', () => {
    expect(phraseFromSharedText('   ')).toEqual({ ok: false, reason: 'empty' })
    expect(phraseFromSharedText('https://exemplo.test/comprovante/123')).toEqual({
      ok: false,
      reason: 'link_only',
    })
  })

  it('texto acima do teto é cortado antes de ler', () => {
    const long = `R$ 10,00 ${'x'.repeat(SHARED_TEXT_MAX_LENGTH)} R$ 99,00`
    expect(phraseFromSharedText(long)).toEqual({ ok: true, phrase: '10,00' })
  })
})
