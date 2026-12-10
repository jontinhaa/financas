/**
 * Cadeia de provedores de IA, lida das variáveis de ambiente (ADR 0019).
 *
 *   LLM_CHAIN=groq,bedrock          ordem de tentativa (até 4)
 *   LLM_<NOME>_API_KEY=...          chave do provedor
 *   LLM_<NOME>_MODEL=...            modelo (os presets já trazem um)
 *   LLM_<NOME>_BASE_URL=...         endereço compatível com a API da OpenAI
 *   LLM_BEDROCK_REGION=us-east-1    só para o preset bedrock
 *
 * Qualquer API no formato da OpenAI entra na cadeia: Groq, Bedrock, OpenRouter,
 * Cerebras, Ollama, ou um gateway próprio (OmniRoute, LiteLLM). Sem cadeia
 * válida, a IA fica desligada e o app segue só com o parser local.
 */

export interface ProviderConfig {
  name: string
  /** Sem barra no fim: ".../v1". */
  baseUrl: string
  /** Vazia só em endereço local (Ollama na própria máquina). */
  apiKey: string
  model: string
  timeoutMs: number
}

interface Preset {
  baseUrl: (env: EnvReader) => string | null
  model: string | null
}

type EnvReader = (name: string) => string | undefined

const REGION = /^[a-z]{2}(?:-[a-z]+)+-\d$/

const PRESETS: Record<string, Preset> = {
  groq: { baseUrl: () => 'https://api.groq.com/openai/v1', model: 'openai/gpt-oss-20b' },
  bedrock: {
    baseUrl: (env) => {
      const region = env('LLM_BEDROCK_REGION') ?? 'us-east-1'
      return REGION.test(region)
        ? `https://bedrock-runtime.${region}.amazonaws.com/openai/v1`
        : null
    },
    model: 'openai.gpt-oss-20b-1:0',
  },
  openrouter: { baseUrl: () => 'https://openrouter.ai/api/v1', model: null },
  cerebras: { baseUrl: () => 'https://api.cerebras.ai/v1', model: 'gpt-oss-120b' },
  ollama: { baseUrl: () => 'http://127.0.0.1:11434/v1', model: null },
}

/** Mais que isso só atrasa a resposta: cada um tem seu tempo-limite. */
export const MAX_PROVIDERS = 4
const DEFAULT_TIMEOUT_MS = 8000
const NAME = /^[a-z][a-z0-9_]{0,19}$/
const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]', 'host.docker.internal'])

/**
 * A chave vai no cabeçalho, então o endereço precisa ser https (ou local, para
 * Ollama e testes) e não pode trazer usuário, senha, query nem âncora.
 */
export function isAllowedBaseUrl(value: string): boolean {
  let url: URL
  try {
    url = new URL(value)
  } catch {
    return false
  }
  const local = LOCAL_HOSTS.has(url.hostname)
  return (
    (url.protocol === 'https:' || (url.protocol === 'http:' && local)) &&
    url.username === '' &&
    url.password === '' &&
    url.search === '' &&
    url.hash === ''
  )
}

const isLocal = (baseUrl: string) => LOCAL_HOSTS.has(new URL(baseUrl).hostname)

/** Lê a cadeia. Cada provedor com problema sai da lista e o log diz por quê (sem a chave). */
export function parseLlmChain(env: EnvReader, log: (message: string) => void): ProviderConfig[] {
  const names = (env('LLM_CHAIN') ?? '')
    .split(',')
    .map((n) => n.trim().toLowerCase())
    .filter((n) => n !== '')
  const providers: ProviderConfig[] = []
  for (const name of names) {
    if (providers.length >= MAX_PROVIDERS) {
      log(`llm: cadeia com mais de ${String(MAX_PROVIDERS)} provedores; ${name} ficou de fora`)
      continue
    }
    if (!NAME.test(name) || providers.some((p) => p.name === name)) {
      log(`llm: nome de provedor inválido ou repetido em LLM_CHAIN`)
      continue
    }
    const prefix = `LLM_${name.toUpperCase()}_`
    const preset = PRESETS[name]
    const baseUrl = (env(`${prefix}BASE_URL`) ?? preset?.baseUrl(env) ?? '').replace(/\/+$/, '')
    if (baseUrl === '' || !isAllowedBaseUrl(baseUrl)) {
      log(`llm: ${name} sem ${prefix}BASE_URL válido (https, ou http local)`)
      continue
    }
    const apiKey = env(`${prefix}API_KEY`) ?? ''
    if (apiKey === '' && !isLocal(baseUrl)) {
      log(`llm: ${name} sem ${prefix}API_KEY`)
      continue
    }
    const model = env(`${prefix}MODEL`) ?? preset?.model ?? ''
    if (model === '') {
      log(`llm: ${name} sem ${prefix}MODEL`)
      continue
    }
    const timeout = Number(env(`${prefix}TIMEOUT_MS`) ?? DEFAULT_TIMEOUT_MS)
    providers.push({
      name,
      baseUrl,
      apiKey,
      model,
      timeoutMs:
        Number.isInteger(timeout) && timeout >= 1000 && timeout <= 30000
          ? timeout
          : DEFAULT_TIMEOUT_MS,
    })
  }
  return providers
}
