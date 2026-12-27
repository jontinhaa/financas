/** Versão nova do app Android: o que há, o que mudou e de onde baixar (ADR 0041). */
import type { AppSupabaseClient } from '../lib/supabaseTypes.ts'

export type ReleaseChannel = 'teste' | 'oficial'

export interface AppRelease {
  versionCode: number
  version: string
  /** O que mudou desde a versão instalada, também quando a pessoa pulou alguma. */
  notes: string[]
  sizeBytes: number
  sha256: string
  /** Alguma das versões pela frente deixou a instalada sem funcionar com o servidor. */
  required: boolean
}

export interface ReleaseGateway {
  /** `release` nula = está em dia. Resposta nula = não deu para saber, e o app segue normal. */
  newer: (
    channel: ReleaseChannel,
    installed: number,
  ) => Promise<{ release: AppRelease | null } | null>
  /** Endereço curto, que vale por uma hora; null = não deu agora. */
  downloadUrl: (channel: ReleaseChannel, versionCode: number) => Promise<string | null>
}

type Row = Omit<AppRelease, 'versionCode' | 'sizeBytes'> & {
  version_code: number
  size_bytes: number
}

/** Junta as versões puladas numa só: a mais nova, com tudo o que mudou, sem repetir. */
export function mergeReleases(rows: readonly Row[]): AppRelease | null {
  const sorted = [...rows].sort((a, b) => b.version_code - a.version_code)
  const [newest] = sorted
  if (newest === undefined) return null
  return {
    versionCode: newest.version_code,
    version: newest.version,
    notes: [...new Set(sorted.flatMap((r) => r.notes))],
    sizeBytes: newest.size_bytes,
    sha256: newest.sha256,
    required: sorted.some((r) => r.required),
  }
}

export function createSupabaseReleaseGateway(client: AppSupabaseClient): ReleaseGateway {
  return {
    async newer(channel, installed) {
      try {
        const { data, error } = await client.rpc('newer_app_releases', {
          p_channel: channel,
          p_after: installed,
        })
        return error === null ? { release: mergeReleases(data) } : null
      } catch {
        return null
      }
    },
    async downloadUrl(channel, versionCode) {
      try {
        const { data, error } = await client.storage
          .from('app-releases')
          .createSignedUrl(`${channel}/${String(versionCode)}.apk`, 3600)
        return error === null ? data.signedUrl : null
      } catch {
        return null
      }
    },
  }
}
