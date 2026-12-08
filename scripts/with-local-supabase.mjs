// Roda um comando com as URLs e chaves do Supabase LOCAL no ambiente.
// Uso: node scripts/with-local-supabase.mjs vitest run -c vitest.integration.config.ts
// As chaves vêm do `supabase status` na hora; nada fica escrito em disco.
import { execSync, spawnSync } from 'node:child_process'

const raw = execSync('pnpm exec supabase status -o json', { encoding: 'utf8' })
const status = JSON.parse(raw.slice(raw.indexOf('{')))

const env = {
  ...process.env,
  SUPABASE_URL: status.API_URL,
  SUPABASE_PUBLISHABLE_KEY: status.PUBLISHABLE_KEY,
  SUPABASE_SECRET_KEY: status.SECRET_KEY,
  MAILPIT_URL: status.MAILPIT_URL,
}

const [command, ...args] = process.argv.slice(2)
if (!command) {
  console.error('informe o comando a rodar')
  process.exit(2)
}
const result = spawnSync(command, args, {
  stdio: 'inherit',
  env,
  shell: process.platform === 'win32',
})
process.exit(result.status ?? 1)
