/**
 * pnpm lupa:avaliar — roda o gabarito da lupa com a IA de verdade (ADR 0037),
 * pela mesma cadeia de provedores da função (LLM_CHAIN, LLM_<NOME>_API_KEY…).
 * Fica fora do CI porque gasta chamadas e depende da chave.
 *
 * Lê só as variáveis que já estão no ambiente do terminal; nunca abre .env.
 * No PowerShell, por exemplo:
 *   $env:LLM_CHAIN = "groq"; $env:LLM_GROQ_API_KEY = "<a chave>"; pnpm lupa:avaliar
 *
 * Metas (plano, seção 4.3): top-1 ≥ 90% nas positivas, nenhum "exato" em
 * negativa e 100% das excluídas explicadas. Imprime um resumo para colar no PR.
 */
import { lensAiTask } from '../../../packages/core/src/assistant/aiTasks.ts'
import { CATALOG } from '../../../packages/core/src/insights/catalog.ts'
import {
  lensCandidates,
  NO_LENS_ANSWER,
  settleLens,
  type LensAnswer,
} from '../../../packages/core/src/insights/lens/answer.ts'
import { GOLDEN, type GoldenCase } from '../../../packages/core/src/insights/lens/golden.ts'
import { llmRouterFromEnv } from '../_shared/llm/index.ts'
import { APP_DEADLINE_MS } from './handler.ts'

/** Pausa entre chamadas, para caber no limite por minuto do plano grátis. */
const PAUSE_MS = 2500

const llm = llmRouterFromEnv((message) => console.error(message))
if (!llm.enabled) {
  console.error(
    'Sem provedor de IA no ambiente. Defina LLM_CHAIN e a chave (LLM_GROQ_API_KEY) no terminal e rode de novo.',
  )
  Deno.exit(1)
}

interface Row {
  c: GoldenCase
  answer: LensAnswer | null
}

async function ask(c: GoldenCase): Promise<LensAnswer | null> {
  const candidates = lensCandidates(c.question, CATALOG)
  if (candidates.length === 0) return NO_LENS_ANSWER
  const result = await llm.run(lensAiTask(candidates), c.question, APP_DEADLINE_MS)
  if (!result.ok) return null
  return settleLens(
    result.value,
    candidates.map((e) => e.id),
    CATALOG,
  )
}

const rows: Row[] = []
for (const [i, c] of GOLDEN.entries()) {
  rows.push({ c, answer: await ask(c) })
  console.error(`${String(i + 1)}/${String(GOLDEN.length)}`)
  await new Promise((resolve) => setTimeout(resolve, PAUSE_MS))
}

const pct = (n: number, d: number) => (d === 0 ? '-' : `${((100 * n) / d).toFixed(1)}%`)
const positives = rows.filter((r) => r.c.kind === 'positive')
const negatives = rows.filter((r) => r.c.kind === 'negative')
const excluded = rows.filter((r) => r.c.kind === 'excluded')
const failed = rows.filter((r) => r.answer === null)

const top1 = positives.filter((r) => r.answer?.match != null && r.c.accept.includes(r.answer.match))
const top3 = positives.filter((r) => {
  const a = r.answer
  if (a === null) return false
  const ids = [a.match, ...a.alternatives].filter((id) => id !== null).slice(0, 3)
  return r.c.accept.some((id) => ids.includes(id))
})
const exactNeg = negatives.filter((r) => r.answer?.coverage === 'exact')
const explained = excluded.filter(
  (r) => r.answer !== null && r.c.accept.includes(r.answer.excluded ?? ''),
)

console.log(`## Gabarito da lupa com a IA (${String(GOLDEN.length)} perguntas)

- Top-1 nas positivas: ${pct(top1.length, positives.length)} (meta ≥ 90%)
- Top-3 nas positivas: ${pct(top3.length, positives.length)}
- Negativas que viraram "exato": ${String(exactNeg.length)} de ${String(negatives.length)} (meta 0)
- Excluídas explicadas: ${pct(explained.length, excluded.length)} (meta 100%)
- Chamadas que falharam (ficaria o resultado local): ${String(failed.length)}
`)

const misses = [
  ...positives
    .filter((r) => !top1.includes(r))
    .map(
      (r) =>
        `- positiva: "${r.c.question}" → ${r.answer?.match ?? 'nenhuma'} (${r.answer?.coverage ?? 'falhou'}); esperado ${r.c.accept.join(' ou ')}`,
    ),
  ...exactNeg.map((r) => `- negativa virou exato: "${r.c.question}" → ${r.answer?.match ?? ''}`),
  ...excluded
    .filter((r) => !explained.includes(r))
    .map((r) => `- excluída sem motivo: "${r.c.question}"`),
]
if (misses.length > 0) console.log(`### Erros\n\n${misses.join('\n')}`)
