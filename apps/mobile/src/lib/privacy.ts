/**
 * Valores escondidos (ADR 0049). A troca acontece no texto, na última hora: tela
 * nova já nasce protegida, sem precisar lembrar dela. O que a pessoa está
 * digitando continua aparecendo.
 */
import { useSyncExternalStore } from 'react'

import { prefs } from './deviceStorage.ts'

const NAME = 'esconder-valores'
let hidden = prefs.get(NAME) === 'sim'
const listeners = new Set<() => void>()

export function setValuesHidden(value: boolean): void {
  hidden = value
  prefs.set(NAME, value ? 'sim' : 'nao')
  for (const listener of listeners) listener()
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export const valuesHidden = () => hidden

export function useValuesHidden(): boolean {
  return useSyncExternalStore(subscribe, valuesHidden)
}

/** "R$ 1.234,56", com sinal, sem centavos ou abreviado ("R$ 40 mil"). */
const MONEY = /[+\u2212-]?R\$\s?\d[\d.]*(?:,\d+)?(?:\s(?:mil|mi|milhão|milhões)\b)?/gu

export const HIDDEN_MONEY = 'R$\u00a0••••'

export function maskMoney(text: string): string {
  return text.includes('R$') ? text.replace(MONEY, HIDDEN_MONEY) : text
}

/** Para o leitor de tela: "bolinha bolinha bolinha" não diz nada. */
export function maskSpoken(text: string): string {
  return text.includes('R$') ? text.replace(MONEY, 'valor escondido') : text
}

/** Rótulo de leitor de tela em peça que não é Txt nem Press (gráfico, barra). */
export function useSpoken(): (text: string) => string {
  return useValuesHidden() ? maskSpoken : same
}
const same = (text: string) => text
