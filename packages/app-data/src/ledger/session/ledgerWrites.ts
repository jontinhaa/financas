/**
 * Contador de gravações no livro-caixa feitas por este aparelho. Quem guarda
 * leitura em memória (os painéis, ADR 0035) usa o número na chave: depois de
 * qualquer gravação, a próxima leitura vai ao banco de novo.
 */
import type { LedgerGateway } from '../data/ledgerGateway.ts'

/** Métodos que só leem. Todo o resto do gateway conta como gravação. */
const READ_PREFIXES = ['list', 'get', 'count', 'first', 'hash', 'interpret']

let version = 0
const listeners = new Set<() => void>()

export function ledgerWriteVersion(): number {
  return version
}

export function subscribeLedgerWrites(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** Avisa que os dados mudaram: depois de gravar, ou quando o servidor trouxe novidade. */
export function noteLedgerChange(): void {
  version += 1
  for (const listener of listeners) listener()
}

export function isReadMethod(name: string): boolean {
  return READ_PREFIXES.some((prefix) => name.startsWith(prefix))
}

/**
 * O mesmo gateway, avisando depois de cada gravação (deu certo ou não: na
 * dúvida, a leitura seguinte vai ao banco).
 */
export function trackLedgerWrites(gateway: LedgerGateway): LedgerGateway {
  return new Proxy(gateway, {
    get(target, property, receiver) {
      const value: unknown = Reflect.get(target, property, receiver)
      if (typeof value !== 'function' || typeof property !== 'string' || isReadMethod(property)) {
        return value
      }
      return (...args: unknown[]) => {
        const result: unknown = Reflect.apply(value, target, args)
        if (result instanceof Promise) return result.finally(noteLedgerChange)
        noteLedgerChange()
        return result
      }
    },
  })
}
