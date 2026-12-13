/**
 * Ponto de entrada da transcrição nas funções. Um por instância, para o
 * disjuntor valer entre pedidos enquanto ela está quente.
 */
import { parseSttConfig } from './config.ts'
import { createTranscriber, type Transcriber } from './transcribe.ts'

export { DISABLED_STT } from './transcribe.ts'
export type { Transcriber, TranscribeResult } from './transcribe.ts'

export function transcriberFromEnv(log: (message: string) => void): Transcriber {
  return createTranscriber({ config: parseSttConfig((name) => Deno.env.get(name), log), log })
}
