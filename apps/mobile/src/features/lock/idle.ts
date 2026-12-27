/** Regras de tempo do bloqueio (ADR 0040). Puras, para o teste não depender de relógio. */

/** Fora do app por mais que isto, ele pede a digital para voltar. A pessoa escolhe nos Ajustes. */
export const LOCK_CHOICES = ['agora', '2', '10'] as const
export type LockAfter = (typeof LOCK_CHOICES)[number]
export const lockAfterMs = (choice: LockAfter) =>
  choice === 'agora' ? 0 : Number(choice) * 60 * 1000
export const readLockAfter = (saved: string | null): LockAfter =>
  LOCK_CHOICES.find((c) => c === saved) ?? '2'
/** Aparelho sem nenhuma trava: sem uso por isto, sai da conta, como no site (ADR 0011). */
export const SIGN_OUT_AFTER_MS = 30 * 60 * 1000

/** Passou do limite? Relógio que andou para trás conta como passou. */
export function isPast(lastUse: number, now: number, limit: number): boolean {
  const away = now - lastUse
  return away < 0 || away >= limit
}
