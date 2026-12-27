/**
 * Estado da lupa (ADR 0037). Enquanto ele digita, o resultado é o local
 * (core, no aparelho). Enter ou "Perguntar à IA" chama a função assistant;
 * a resposta passa de novo pelo Zod e pela trava do core antes de aparecer.
 * A resposta da IA fica guardada por pergunta normalizada enquanto o app
 * estiver aberto, para não gastar a cota duas vezes com a mesma pergunta.
 */
import {
  aiInterpretationSchema,
  CATALOG,
  lensCandidates,
  localLensAnswer,
  normalizeLensText,
  settleLens,
  type LensAnswer,
} from '@financas/core'
import { useMemo, useState } from 'react'

import type { LedgerGateway } from '../../ledger/data/ledgerGateway.ts'
import type { LedgerErrorCode, LedgerResult } from '../../ledger/domain/errors.ts'

/** Respostas da IA por pergunta normalizada; vive o tempo do app aberto. */
export type LensCache = Map<string, LensAnswer>

export type LensAiState =
  | { kind: 'idle' }
  | { kind: 'loading'; key: string }
  | { kind: 'error'; key: string; error: LedgerErrorCode }

export interface LensView {
  answer: LensAnswer | null
  byAi: boolean
  aiError: LedgerErrorCode | null
  loading: boolean
  /** Já tem resposta da IA para esta pergunta (não precisa perguntar de novo). */
  answered: boolean
}

async function askAi(gateway: LedgerGateway, text: string): Promise<LedgerResult<LensAnswer>> {
  const reply = await gateway.interpretWithAi('lens', text)
  if (!reply.ok) return reply
  const parsed = aiInterpretationSchema.safeParse(reply.value)
  if (!parsed.success || parsed.data.task !== 'lens') return { ok: false, error: 'ai_unavailable' }
  // A função já passou pela trava; o app passa de novo, com as candidatas que
  // ele mesmo calcula, para nunca mostrar um id que a busca não daria.
  const candidates = lensCandidates(text, CATALOG).map((entry) => entry.id)
  return { ok: true, value: settleLens(parsed.data.result, candidates, CATALOG) }
}

export function useLens(gateway: LedgerGateway, cache: LensCache) {
  const [text, setText] = useState('')
  const [ai, setAi] = useState<LensAiState>({ kind: 'idle' })
  const [, setVersion] = useState(0)

  const key = normalizeLensText(text)
  const local = useMemo(() => (key === '' ? null : localLensAnswer(text, CATALOG)), [key, text])
  const cached = key === '' ? undefined : cache.get(key)

  const view: LensView = {
    answer: cached ?? local,
    byAi: cached !== undefined,
    aiError: ai.kind === 'error' && ai.key === key ? ai.error : null,
    loading: ai.kind === 'loading' && ai.key === key,
    answered: cached !== undefined,
  }

  async function ask(): Promise<void> {
    const askedKey = key
    if (askedKey === '' || cache.has(askedKey) || view.loading) return
    setAi({ kind: 'loading', key: askedKey })
    const result = await askAi(gateway, text.trim())
    if (result.ok) {
      cache.set(askedKey, result.value)
      setVersion((v) => v + 1)
      setAi({ kind: 'idle' })
    } else {
      setAi({ kind: 'error', key: askedKey, error: result.error })
    }
  }

  return { text, setText, view, ask }
}
