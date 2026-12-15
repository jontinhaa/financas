import type { ParsedEntry, Question } from '@financas/core'
import { createContext } from 'react'

/** Um botão debaixo da resposta: a pergunta já vai pronta, sem parser nem IA (ADR 0023). */
export interface ChatAction {
  label: string
  question: Question
}

/** Uma mensagem da conversa. Fica só na memória do aparelho (ADR 0021). */
export type ChatMessage =
  | { id: string; from: 'user'; text: string }
  | {
      id: string
      from: 'financin'
      kind: 'text'
      text: string
      note: string | null
      actions: readonly ChatAction[]
    }
  | {
      id: string
      from: 'financin'
      kind: 'entry'
      entry: ParsedEntry
      byAi: boolean
      status: 'pending' | 'saving' | 'saved' | 'discarded'
      error: string | null
      savedId: string | null
    }

export interface FinancinState {
  messages: readonly ChatMessage[]
  busy: boolean
  /** Muda quando o chat grava um lançamento: a tela de trás relê os dados. */
  dataVersion: number
  send: (text: string) => void
  /** Toque num botão de uma resposta. */
  pick: (messageId: string, index: number) => void
  /** Ao abrir o chat: puxa assunto com um destaque do mês, uma vez por sessão. */
  greet: () => void
  saveEntry: (messageId: string) => void
  discardEntry: (messageId: string) => void
}

export const FinancinContext = createContext<FinancinState | null>(null)
