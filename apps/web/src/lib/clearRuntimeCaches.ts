/**
 * Apaga do Cache Storage tudo que não é a casca do app (o precache do
 * Workbox). Hoje o service worker não guarda nada da API (ADR 0013); isto é a
 * segunda barreira, para um cache de dados criado no futuro não sobreviver ao
 * logout num aparelho compartilhado. Falha aqui nunca impede a saída.
 */
export async function clearRuntimeCaches(
  // Fora de contexto seguro (http sem localhost) e no jsdom, `caches` não existe.
  storage: CacheStorage | undefined = 'caches' in globalThis ? globalThis.caches : undefined,
) {
  if (storage === undefined) return
  try {
    const names = await storage.keys()
    await Promise.all(
      names
        .filter((name) => !name.startsWith('workbox-precache'))
        .map((name) => storage.delete(name)),
    )
  } catch {
    // Navegador sem Cache Storage (aba anônima antiga, contexto inseguro): nada a limpar.
  }
}
