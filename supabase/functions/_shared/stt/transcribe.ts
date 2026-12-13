/**
 * Transcrição de áudio (fatia 13, aditivo ao ADR 0019):
 * POST {baseUrl}/audio/transcriptions no formato da OpenAI (a Groq aceita).
 *
 * O corpo leva só o arquivo e os campos fixos abaixo. O `prompt` é uma
 * constante genérica que puxa a escrita de valores em algarismos; nunca leva
 * nome de conta, categoria, valor do banco nem nada da pessoa (regra 5, com
 * teste). Nunca lança e nunca loga o texto: só provedor, falha, status e tempo.
 */
import { createCircuit } from '../llm/circuit.ts'
import { classify, retryAfterMs, type FailureKind } from '../llm/openaiCompatible.ts'
import type { SttConfig } from './config.ts'

/**
 * Mostra ao modelo como escrever valores (algarismos e "R$"). Igual para todo
 * mundo. De propósito, não é uma frase que alguém fale ao lançar um gasto:
 * assim um eco dele, inteiro ou cortado, nunca se confunde com fala de verdade.
 */
export const STT_PROMPT = 'Valores em reais, com algarismos: R$ 12,50 e R$ 1.234,00.'

/** Caixa, acento, pontuação e espaços de fora, para comparar com o prompt. */
function comparable(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}

/** As 4 primeiras palavras do prompt: ninguém abre um gasto falado assim. */
const PROMPT_START = comparable(STT_PROMPT).split(' ').slice(0, 4).join(' ')

/**
 * No silêncio, o Whisper às vezes devolve o próprio prompt, inteiro ou cortado
 * no fim. Esse eco poderia virar um gasto de R$ 12,50; vira texto vazio, que o
 * bot trata como ruído. A regra: o texto que começa pelas 4 primeiras palavras
 * do prompt, palavra inteira, é descartado. Um eco que perde o começo, ou que
 * é cortado antes da 4ª palavra, não é pego; aí vale o que a pessoa vê na
 * prévia antes de confirmar.
 */
export function withoutPromptEcho(text: string): string {
  const c = comparable(text)
  return c === PROMPT_START || c.startsWith(`${PROMPT_START} `) ? '' : text
}

/** Mais que isso não é um gasto falado; corta antes do parser. */
const MAX_TEXT_LENGTH = 2000

export type TranscribeResult =
  { ok: true; text: string } | { ok: false; reason: 'disabled' | 'unavailable' }

export interface Transcriber {
  readonly enabled: boolean
  transcribe(audio: Uint8Array<ArrayBuffer>): Promise<TranscribeResult>
}

export interface TranscriberDeps {
  config: SttConfig | null
  fetch?: typeof fetch
  now?: () => number
  log: (message: string) => void
}

/** Os campos do pedido, além do arquivo. Exportado para o teste de payload. */
export function sttFields(config: SttConfig): Record<string, string> {
  return {
    model: config.model,
    language: 'pt',
    response_format: 'json',
    temperature: '0',
    prompt: STT_PROMPT,
  }
}

export function sttForm(config: SttConfig, audio: Uint8Array<ArrayBuffer>): FormData {
  const form = new FormData()
  // Nome fixo: o nome que veio do Telegram não sai daqui.
  form.append('file', new Blob([audio], { type: 'audio/ogg' }), 'voz.ogg')
  for (const [key, value] of Object.entries(sttFields(config))) form.append(key, value)
  return form
}

export function createTranscriber(deps: TranscriberDeps): Transcriber {
  const config = deps.config
  const doFetch = deps.fetch ?? fetch
  const now = deps.now ?? Date.now
  const circuit = createCircuit(config === null ? [] : [config.name], now)

  return {
    enabled: config !== null,
    async transcribe(audio) {
      if (config === null) return { ok: false, reason: 'disabled' }
      if (circuit.isOpen(config.name)) {
        deps.log(`stt: ${config.name} pausado`)
        return { ok: false, reason: 'unavailable' }
      }
      const start = now()
      const done = (kind: FailureKind | 'ok', status: number | null) => {
        const ms = String(now() - start)
        deps.log(
          `stt: ${config.name} ${kind} ${status === null ? 'sem status' : String(status)} em ${ms}ms`,
        )
      }
      const headers: Record<string, string> = {}
      if (config.apiKey !== '') headers.Authorization = `Bearer ${config.apiKey}`
      let res: Response
      try {
        res = await doFetch(`${config.baseUrl}/audio/transcriptions`, {
          method: 'POST',
          headers,
          body: sttForm(config, audio),
          signal: AbortSignal.timeout(config.timeoutMs),
          // A URL foi validada; um redirecionamento levaria o áudio para outro destino.
          redirect: 'error',
        })
      } catch {
        done('unavailable', null)
        circuit.trip(config.name, 'unavailable', null)
        return { ok: false, reason: 'unavailable' }
      }
      if (!res.ok) {
        await res.body?.cancel()
        const kind = classify(res.status)
        const retry =
          kind === 'rate_limited' ? retryAfterMs(res.headers.get('retry-after'), start) : null
        done(kind, res.status)
        // 400 e 422 falam deste áudio (corrompido, formato estranho), não do
        // provedor: não pausam a transcrição de todo mundo. O 404 (modelo ou
        // URL errados) continua pausando.
        if (res.status !== 400 && res.status !== 422) circuit.trip(config.name, kind, retry)
        return { ok: false, reason: 'unavailable' }
      }
      let text: unknown
      try {
        text = ((await res.json()) as { text?: unknown } | null)?.text
      } catch {
        text = undefined
      }
      if (typeof text !== 'string') {
        done('bad_output', res.status)
        return { ok: false, reason: 'unavailable' }
      }
      circuit.succeed(config.name)
      done('ok', res.status)
      return { ok: true, text: withoutPromptEcho(text.trim().slice(0, MAX_TEXT_LENGTH)) }
    },
  }
}

/** Transcrição desligada: o bot pede para mandar por texto. */
export const DISABLED_STT: Transcriber = createTranscriber({ config: null, log: () => {} })
