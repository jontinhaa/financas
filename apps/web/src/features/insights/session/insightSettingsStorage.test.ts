import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  readInsightSettings,
  readStoredInsightSettingsText,
  resetInsightSettings,
  saveInsightSettings,
  subscribeInsightSettings,
} from './insightSettingsStorage.ts'

const categories = [
  { id: 'sal', name: 'Salário' },
  { id: 'extra', name: 'Extra' },
]

afterEach(() => {
  localStorage.clear()
})

describe('ajustes dos painéis no aparelho', () => {
  it('guarda só o que mudou e soma as trocas', () => {
    saveInsightSettings({ smallExpenseMaxCents: 1500 })
    saveInsightSettings({ salaryCategoryIds: ['sal', 'extra'] })
    const settings = readInsightSettings(categories)
    expect(settings.smallExpenseMaxCents).toBe(1500)
    expect(settings.salaryCategoryIds).toEqual(['sal', 'extra'])
    expect(settings.savingsYearlyRateBasisPoints).toBe(1450)
  })

  it('JSON quebrado e reset voltam aos padrões', () => {
    localStorage.setItem('financas:paineis-ajustes', '{quebrado')
    expect(readInsightSettings(categories).salaryCategoryIds).toEqual(['sal'])
    saveInsightSettings({ smallExpenseMaxCents: 100 })
    resetInsightSettings()
    expect(readInsightSettings(categories).smallExpenseMaxCents).toBe(2000)
  })

  it('avisa quem assinou quando os ajustes mudam', () => {
    const listener = vi.fn()
    const stop = subscribeInsightSettings(listener)
    saveInsightSettings({ smallExpenseMaxCents: 1500 })
    expect(readStoredInsightSettingsText()).toBe('{"smallExpenseMaxCents":1500}')
    resetInsightSettings()
    expect(listener).toHaveBeenCalledTimes(2)
    stop()
    saveInsightSettings({ smallExpenseMaxCents: 1000 })
    expect(listener).toHaveBeenCalledTimes(2)
  })
})
