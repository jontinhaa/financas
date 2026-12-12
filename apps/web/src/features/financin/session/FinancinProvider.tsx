import { smallTalkOf, type Question } from '@financas/core'
import { useCallback, useMemo, useRef, useState, type ReactNode } from 'react'

import { LEDGER_ERROR_MESSAGES } from '../../ledger/domain/errors.ts'
import { useLedgerData, useLedgerGateway } from '../../ledger/session/useLedger.ts'
import { useAssistant, type AskOutcome } from '../../assistant/session/useAssistant.ts'
import { INTRO, LOADING_DATA, smallTalkReply } from '../domain/texts.ts'
import { FinancinContext, type ChatMessage, type FinancinState } from './financinContext.ts'

/** Teto da conversa na memória: o mais antigo sai primeiro. */
export const MAX_MESSAGES = 40

const AI_NOTE_QUESTION = 'Entendi a pergunta com a ajuda da IA.'

/**
 * A conversa com o Financin (ADR 0021). Vive na moldura logada (AppShell):
 * sobrevive a fechar o chat e trocar de tela, e some ao sair da conta, junto
 * com os dados. Nada é salvo no aparelho nem no banco.
 *
 * Cada frase segue o mesmo caminho da caixa "Lance ou pergunte" (ADR 0019):
 * conversa miúda e continuações são resolvidas aqui; o resto vai para o
 * `useAssistant`, que tenta o core primeiro e só chama a IA se a pessoa ligou.
 */
export function FinancinProvider({ children }: { children: ReactNode }) {
  const ask = useAssistant()
  const gateway = useLedgerGateway()
  const { status } = useLedgerData()
  const nextId = useRef(0)
  const newId = () => {
    nextId.current += 1
    return `m${String(nextId.current)}`
  }
  const [messages, setMessages] = useState<ChatMessage[]>(() => [
    { id: 'intro', from: 'financin', kind: 'text', text: INTRO, note: null },
  ])
  const [busy, setBusy] = useState(false)
  const [dataVersion, setDataVersion] = useState(0)
  // A última pergunta respondida: base para "e no mês passado?".
  const previous = useRef<Question | null>(null)
  const busyRef = useRef(false)

  const push = useCallback((...added: ChatMessage[]) => {
    setMessages((list) => [...list, ...added].slice(-MAX_MESSAGES))
  }, [])

  const update = useCallback((id: string, change: (m: ChatMessage) => ChatMessage) => {
    setMessages((list) => list.map((m) => (m.id === id ? change(m) : m)))
  }, [])

  const reply = useCallback(
    (text: string, note: string | null = null) => {
      push({ id: newId(), from: 'financin', kind: 'text', text, note })
    },
    [push],
  )

  const showOutcome = useCallback(
    (outcome: AskOutcome) => {
      switch (outcome.kind) {
        case 'answer':
          previous.current = outcome.question
          reply(outcome.text, outcome.byAi ? AI_NOTE_QUESTION : null)
          return
        case 'failure':
          reply(outcome.message)
          return
        case 'entry':
          push({
            id: newId(),
            from: 'financin',
            kind: 'entry',
            entry: outcome.entry,
            byAi: outcome.byAi,
            status: 'pending',
            error: null,
            savedId: null,
          })
      }
    },
    [push, reply],
  )

  const send = useCallback(
    (raw: string) => {
      const text = raw.trim()
      if (text === '' || busyRef.current) return
      push({ id: newId(), from: 'user', text })

      const talk = smallTalkOf(text)
      if (talk !== null) {
        reply(smallTalkReply(talk))
        return
      }
      if (status !== 'ready') {
        reply(LOADING_DATA)
        return
      }
      busyRef.current = true
      setBusy(true)
      void ask(text, previous.current)
        .then(showOutcome, () => {
          reply(LEDGER_ERROR_MESSAGES.unknown)
        })
        .finally(() => {
          busyRef.current = false
          setBusy(false)
        })
    },
    [ask, push, reply, showOutcome, status],
  )

  const saveEntry = useCallback(
    (messageId: string) => {
      const message = messages.find((m) => m.id === messageId)
      if (message?.from !== 'financin' || message.kind !== 'entry') return
      if (message.status !== 'pending') return
      const { entry } = message
      update(messageId, (m) =>
        m.from === 'financin' && m.kind === 'entry' ? { ...m, status: 'saving', error: null } : m,
      )
      void gateway
        .createTransaction({
          accountId: entry.accountId,
          categoryId: entry.categoryId,
          amountCents: entry.amountCents,
          occurredOn: entry.occurredOn,
          description: entry.description,
        })
        .then((outcome) => {
          update(messageId, (m) => {
            if (m.from !== 'financin' || m.kind !== 'entry') return m
            return outcome.ok
              ? { ...m, status: 'saved', savedId: outcome.value.id }
              : { ...m, status: 'pending', error: LEDGER_ERROR_MESSAGES[outcome.error] }
          })
          if (outcome.ok) setDataVersion((v) => v + 1)
        })
    },
    [gateway, messages, update],
  )

  const discardEntry = useCallback(
    (messageId: string) => {
      update(messageId, (m) =>
        m.from === 'financin' && m.kind === 'entry' && m.status === 'pending'
          ? { ...m, status: 'discarded' }
          : m,
      )
    },
    [update],
  )

  const value = useMemo<FinancinState>(
    () => ({ messages, busy, dataVersion, send, saveEntry, discardEntry }),
    [messages, busy, dataVersion, send, saveEntry, discardEntry],
  )

  return <FinancinContext value={value}>{children}</FinancinContext>
}
