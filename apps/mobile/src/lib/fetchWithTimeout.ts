/** Rede de celular às vezes não responde nem cai. Depois disto, vale como sem rede. */
export const REQUEST_TIMEOUT_MS = 20_000

export async function fetchWithTimeout(
  input: Parameters<typeof fetch>[0],
  init?: Parameters<typeof fetch>[1],
): Promise<Response> {
  const controller = new AbortController()
  const timer = setTimeout(() => {
    controller.abort()
  }, REQUEST_TIMEOUT_MS)
  const outer = init?.signal
  const forward = () => {
    controller.abort()
  }
  outer?.addEventListener('abort', forward)
  try {
    return await fetch(input, { ...init, signal: controller.signal })
  } finally {
    clearTimeout(timer)
    outer?.removeEventListener('abort', forward)
  }
}
