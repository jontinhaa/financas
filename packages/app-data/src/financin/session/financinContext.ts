import type { ParsedEntry, Question } from '@financas/core'
import { createContext } from 'react'

import type { ChatLink } from '../../assistant/session/askPlans.ts'
import type { PhraseStart } from '../../entry/fromPhrase.ts'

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
      /** Botões que levam a uma tela (plano, plano novo, "e se eu comprar?"). */
      links?: readonly ChatLink[]
      /** Quase um lançamento: a tela de lançar abre com isto. */
      start?: PhraseStart
      /** Já virou lançamento por aquela tela. */
      done?: boolean
    }
  | {
      id: string
      from: 'financin'
      kind: 'entry'
      entry: ParsedEntry
      /** Escolhida aqui: tocar de novo depois de uma falha não grava dois (ADR 0043). */
      key: string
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
  /** O lançamento foi ajustado e gravado pela tela de lançar. */
  noteSaved: (messageId: string) => void
  /** Volta atrás do que foi lançado aqui. */
  undoEntry: (messageId: string) => void
}

export const FinancinContext = createContext<FinancinState | null>(null)
