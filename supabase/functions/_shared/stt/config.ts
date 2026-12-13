/**
 * Provedor de transcrição de áudio (fatia 13, aditivo ao ADR 0019), lido das
 * variáveis de ambiente. Um provedor só, sem cadeia e sem reserva: o áudio vai
 * inteiro e sem máscara, então ele só vai para o provedor que a política cita.
 *
 *   STT_PROVIDER=groq          liga a transcrição (sem ela, o bot não ouve áudio)
 *   STT_API_KEY=...            no preset groq, cai no LLM_GROQ_API_KEY
 *   STT_MODEL=...              o preset groq traz whisper-large-v3-turbo
 *   STT_BASE_URL=...           endereço compatível com /audio/transcriptions
 *   STT_TIMEOUT_MS=8000        1000 a 30000
 */
import { isAllowedBaseUrl } from '../llm/config.ts'

export interface SttConfig {
  name: string
  /** Sem barra no fim: ".../v1". */
  baseUrl: string
  apiKey: string
  model: string
  timeoutMs: number
}

type EnvReader = (name: string) => string | undefined

const PRESETS: Record<string, { baseUrl: string; model: string; keyFallback: string }> = {
  groq: {
    baseUrl: 'https://api.groq.com/openai/v1',
    model: 'whisper-large-v3-turbo',
    keyFallback: 'LLM_GROQ_API_KEY',
  },
}

const DEFAULT_TIMEOUT_MS = 8000
const NAME = /^[a-z][a-z0-9_]{0,19}$/

/** null = transcrição desligada. O log diz por quê, sem a chave. */
export function parseSttConfig(env: EnvReader, log: (message: string) => void): SttConfig | null {
  const name = (env('STT_PROVIDER') ?? '').trim().toLowerCase()
  if (name === '') return null
  if (!NAME.test(name)) {
    log('stt: STT_PROVIDER inválido')
    return null
  }
  const preset = PRESETS[name]
  const baseUrl = (env('STT_BASE_URL') ?? preset?.baseUrl ?? '').replace(/\/+$/, '')
  if (baseUrl === '' || !isAllowedBaseUrl(baseUrl)) {
    log('stt: sem STT_BASE_URL válido (https, ou http local)')
    return null
  }
  const apiKey =
    env('STT_API_KEY') ?? (preset === undefined ? undefined : env(preset.keyFallback)) ?? ''
  const local = ['127.0.0.1', 'localhost', '[::1]', 'host.docker.internal'].includes(
    new URL(baseUrl).hostname,
  )
  if (apiKey === '' && !local) {
    log('stt: sem STT_API_KEY')
    return null
  }
  const model = env('STT_MODEL') ?? preset?.model ?? ''
  if (model === '') {
    log('stt: sem STT_MODEL')
    return null
  }
  const timeout = Number(env('STT_TIMEOUT_MS') ?? DEFAULT_TIMEOUT_MS)
  return {
    name,
    baseUrl,
    apiKey,
    model,
    timeoutMs:
      Number.isInteger(timeout) && timeout >= 1000 && timeout <= 30000
        ? timeout
        : DEFAULT_TIMEOUT_MS,
  }
}
