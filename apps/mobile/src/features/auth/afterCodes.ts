/**
 * Para onde voltar depois de guardar os códigos de recuperação. A tela deles toma o
 * lugar do app inteiro, então o caminho espera aqui e vale uma vez só.
 */
import type { Href } from 'expo-router'

let next: Href | null = null

export function returnAfterCodes(to: Href): void {
  next = to
}

/** Saiu da conta sem confirmar: a próxima entrada começa no Início. */
export function forgetReturn(): void {
  next = null
}

export function takeReturn(): Href | null {
  const to = next
  next = null
  return to
}
