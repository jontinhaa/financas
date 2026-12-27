/** Baixar, conferir e abrir o instalador. Cada passo pode falhar sem estragar nada. */
import type { AppRelease, ReleaseGateway } from '@financas/app-data/release/release.ts'
import { File, Paths } from 'expo-file-system'

import { env } from '../../lib/env.ts'
import { phone } from '../../lib/phone.ts'

export const channel = env.demo ? 'teste' : 'oficial'

interface Problem {
  problem: 'failed' | 'full'
}
const FAILED: Problem = { problem: 'failed' }

/** Endereço do arquivo pronto para instalar, ou por que não deu. */
export async function fetchRelease(
  gateway: ReleaseGateway,
  release: AppRelease,
  onProgress: (share: number) => void,
): Promise<string | Problem> {
  if (phone === null) return FAILED
  const file = new File(Paths.cache, `fin4n-${String(release.versionCode)}.apk`)
  const intact = async () =>
    file.exists &&
    file.size === release.sizeBytes &&
    (await phone?.sha256(file.uri)) === release.sha256
  try {
    // Baixou antes e fechou o app: não baixa de novo.
    if (await intact()) return file.contentUri
    const url = await gateway.downloadUrl(channel, release.versionCode)
    if (url === null) return FAILED
    if (file.exists) file.delete()
    // O arquivo e a instalação ocupam espaço ao mesmo tempo.
    if (Paths.availableDiskSpace < release.sizeBytes * 2) return { problem: 'full' }
    const task = File.createDownloadTask(url, file, {
      onProgress: ({ bytesWritten }) => {
        onProgress(Math.min(1, bytesWritten / release.sizeBytes))
      },
    })
    await task.downloadAsync()
    if (await intact()) return file.contentUri
    // Veio cortado ou trocado: não abre, e não fica para a próxima.
    if (file.exists) file.delete()
    return FAILED
  } catch {
    return FAILED
  }
}
