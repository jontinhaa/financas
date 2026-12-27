/**
 * Abrir o app sem internet (ADR 0043). Quem já passou pela senha e pelo 2FA
 * neste aparelho continua entrando na cópia local quando o servidor não
 * responde. O retrato só é guardado com a entrada completa (aal2, códigos e
 * política em dia) e some ao sair; sem ele, nada abre.
 */
import type { AuthGateway, SessionData } from '../auth/data/authGateway.ts'
import type { LocalStore } from './offlineLedgerGateway.ts'

const ENTRY = 'fin4n.entrada'
/** Sem falar com o servidor por mais que isto, pede internet para conferir a conta. */
export const OFFLINE_ENTRY_DAYS = 14

interface SavedEntry {
  at: string
  session: SessionData
}

export interface OfflineAuthGateway extends AuthGateway {
  /** Esquece a entrada guardada: a pessoa saiu. */
  forgetEntry: () => Promise<void>
}

const isComplete = (s: SessionData) =>
  s.signedIn &&
  !s.loadFailed &&
  s.currentLevel === 'aal2' &&
  s.verifiedFactors.length > 0 &&
  (s.recoveryCodesRemaining ?? 0) > 0 &&
  s.hasCurrentConsent === true

export function createOfflineAuthGateway(
  remote: AuthGateway,
  store: LocalStore,
  now: () => Date = () => new Date(),
): OfflineAuthGateway {
  async function saved(): Promise<SavedEntry | null> {
    try {
      const text = await store.getItem(ENTRY)
      return text === null ? null : (JSON.parse(text) as SavedEntry)
    } catch {
      return null
    }
  }

  const own: Pick<OfflineAuthGateway, 'loadSession' | 'forgetEntry'> = {
    async loadSession() {
      const session = await remote.loadSession()
      if (isComplete(session)) {
        const entry: SavedEntry = { at: now().toISOString(), session }
        await store.setItem(ENTRY, JSON.stringify(entry)).catch(() => undefined)
        return session
      }
      if (!session.loadFailed) return session
      const entry = await saved()
      if (entry === null || !isComplete(entry.session)) return session
      if (session.email !== null && session.email !== entry.session.email) return session
      const age = now().getTime() - Date.parse(entry.at)
      // Relógio mexido para trás conta como vencido.
      return age >= 0 && age < OFFLINE_ENTRY_DAYS * 86_400_000 ? entry.session : session
    },
    forgetEntry: () => store.removeItem(ENTRY),
  }
  // O resto segue para o gateway de verdade, com o `this` dele.
  return new Proxy(remote, {
    get(target, property) {
      if (property === 'loadSession' || property === 'forgetEntry') return own[property]
      const value: unknown = Reflect.get(target, property, target)
      return typeof value === 'function' ? (value.bind(target) as unknown) : value
    },
  }) as OfflineAuthGateway
}
