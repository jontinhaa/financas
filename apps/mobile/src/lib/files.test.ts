import { isCancel } from './files.ts'

describe('seletor de pasta', () => {
  it('voltar sem escolher é desistência; qualquer outro erro é falha e a tela diz (X7)', () => {
    const coded = (code: string) => Object.assign(new Error('x'), { code })
    expect(isCancel(coded('ERR_PICKER_CANCELLED'))).toBe(true)
    expect(isCancel(coded('ERR_PICK_IN_PROGRESS'))).toBe(false)
    expect(isCancel(new Error('sem seletor'))).toBe(false)
    expect(isCancel(null)).toBe(false)
  })
})
