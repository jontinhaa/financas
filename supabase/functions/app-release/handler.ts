/**
 * Publicar uma versão do app Android (ADR 0041). Quem chama é o fluxo do GitHub, com um
 * token que só serve para isto; a chave de serviço nunca sai do Supabase.
 *
 * Dois passos: `start` devolve um endereço de envio que vale para um arquivo só, e
 * `publish` confere que o arquivo chegou inteiro e o põe na lista que o app consulta.
 */
import { z } from 'zod'

import { errorResponse, jsonResponse, readJson } from '../_shared/http.ts'
import { sameSecret, usableSecret } from '../_shared/secret.ts'

const which = {
  channel: z.enum(['teste', 'oficial']),
  versionCode: z.number().int().min(1).max(2_100_000_000),
}
const bodySchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('start'), ...which }),
  z.object({
    action: z.literal('publish'),
    ...which,
    version: z.string().trim().min(1).max(30),
    notes: z.array(z.string().trim().min(1).max(200)).min(1).max(12),
    sizeBytes: z
      .number()
      .int()
      .min(1)
      .max(50 * 1024 * 1024),
    sha256: z.string().regex(/^[0-9a-f]{64}$/),
    required: z.boolean(),
  }),
])
export type Release = Omit<Extract<z.infer<typeof bodySchema>, { action: 'publish' }>, 'action'>

export interface AppReleaseDeps {
  secret: string | undefined
  log(message: string): void
  /** Endereço de envio de um arquivo, que troca o que estiver lá. */
  uploadUrl(path: string): Promise<string>
  /** Tamanho do arquivo que chegou; null = não chegou. */
  uploadedSize(path: string): Promise<number | null>
  /** Põe na lista e devolve as versões que já podem perder o arquivo. */
  publish(release: Release): Promise<number[]>
  removeFiles(paths: string[]): Promise<void>
}

export const pathOf = (channel: string, versionCode: number) =>
  `${channel}/${String(versionCode)}.apk`

export function createAppReleaseHandler(deps: AppReleaseDeps) {
  const noCors = new Headers()
  return async (req: Request): Promise<Response> => {
    if (req.method !== 'POST') return errorResponse('method_not_allowed', noCors)
    if (!usableSecret(deps.secret)) {
      deps.log('app-release: APP_RELEASE_TOKEN ausente')
      return errorResponse('internal', noCors)
    }
    const given = req.headers.get('x-publish-token')
    if (given === null || !(await sameSecret(given, deps.secret))) {
      return errorResponse('unauthorized', noCors)
    }
    const body = bodySchema.safeParse(await readJson(req, 8192))
    if (!body.success) return errorResponse('invalid_input', noCors)
    try {
      const { data } = body
      const path = pathOf(data.channel, data.versionCode)
      if (data.action === 'start') {
        return jsonResponse(200, { uploadUrl: await deps.uploadUrl(path) }, noCors)
      }
      if ((await deps.uploadedSize(path)) !== data.sizeBytes) {
        return errorResponse('invalid_input', noCors)
      }
      const { action: _action, ...release } = data
      const old = await deps.publish(release)
      // O arquivo velho que ficar não atrapalha ninguém: a próxima publicação tenta de novo.
      if (old.length > 0) {
        await deps.removeFiles(old.map((code) => pathOf(data.channel, code))).catch(() => {
          deps.log('app-release: arquivos antigos não saíram')
        })
      }
      return jsonResponse(200, { ok: true }, noCors)
    } catch {
      deps.log('app-release: falhou')
      return errorResponse('internal', noCors)
    }
  }
}
