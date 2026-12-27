/**
 * Publica o APK montado para o app se atualizar sozinho (ADR 0041).
 * Uso: node scripts/publicar.mjs <arquivo.apk> <canal> <número da versão>
 * Lê FIN4N_SUPABASE_URL e FIN4N_PUBLISH_TOKEN do ambiente do GitHub. Nunca os mostra.
 */
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import path from 'node:path'

const [file, channel, code] = process.argv.slice(2)
const { FIN4N_SUPABASE_URL: url, FIN4N_PUBLISH_TOKEN: token } = process.env
if (!file || !channel || !code || !url || !token) throw new Error('Falta argumento ou variável.')

const here = import.meta.dirname
const release = JSON.parse(readFileSync(path.join(here, '../apk-teste.json'), 'utf8'))
const apk = readFileSync(file)

async function call(body) {
  const response = await fetch(`${url}/functions/v1/app-release`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-publish-token': token },
    body: JSON.stringify(body),
  })
  if (!response.ok) throw new Error(`${body.action}: ${response.status}`)
  return response.json()
}

const which = { channel, versionCode: Number(code) }
const { uploadUrl } = await call({ action: 'start', ...which })
const sent = await fetch(uploadUrl, {
  method: 'PUT',
  headers: { 'content-type': 'application/vnd.android.package-archive' },
  body: apk,
})
if (!sent.ok) throw new Error(`envio: ${sent.status}`)
await call({
  action: 'publish',
  ...which,
  version: release.versao,
  notes: release.mudou,
  sizeBytes: apk.length,
  sha256: createHash('sha256').update(apk).digest('hex'),
  required: release.obrigatoria === true,
})
console.log(`Versão ${release.versao} (${code}) publicada no canal ${channel}.`)
