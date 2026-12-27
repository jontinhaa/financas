/**
 * Chave que nunca pode ir para o navegador nem para o app: a secreta nova (sb_secret_...) ou
 * a service_role antiga (JWT com role service_role). As duas ignoram a RLS.
 */
export function isServerKey(key: string): boolean {
  if (key.startsWith('sb_secret_')) return true
  const payload = key.split('.')[1]
  if (payload === undefined) return false
  try {
    const base64 = payload.replace(/-/g, '+').replace(/_/g, '/')
    const json: unknown = JSON.parse(atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, '=')))
    return (
      typeof json === 'object' && json !== null && 'role' in json && json.role === 'service_role'
    )
  } catch {
    return false
  }
}
