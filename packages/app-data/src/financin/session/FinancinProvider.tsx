import {
  followUpsFor,
  monthOf,
  openingMessage,
  pickOpening,
  replyToClarify,
  smallTalkOf,
  toLocalDate,
  type Question,
} from '@financas/core'
import { useCallback, useMemo, useRef, useState, type ReactNode } from 'react'

import { LEDGER_ERROR_MESSAGES } from '../../ledger/domain/errors.ts'
import { useLedgerData, useLedgerGateway } from '../../ledger/session/useLedger.ts'
import { formatBRL } from '../../lib/format.ts'
import { answerNote } from '../../assistant/domain/texts.ts'
import { loadDashboard } from '../../dashboard/session/loadDashboard.ts'
import { categoryLabel } from '../../assistant/domain/categoryLabel.ts'
import {
  useAnswerQuestion,
  useAssistant,
  type AskOutcome,
} from '../../assistant/session/useAssistant.ts'
import { INTRO, LOADING_DATA, smallTalkReply } from '../domain/texts.ts'
import {
  FinancinContext,
  type ChatAction,
  type ChatMessage,
  type FinancinState,
} from './financinContext.ts'

/** Teto da conversa na memória: o mais antigo sai primeiro. */
export const MAX_MESSAGES = 40

/**
 * A conversa com o Financin (ADR 0021). Vive na moldura logada (AppShell):
 * sobrevive a fechar o chat e trocar de tela, e some ao sair da conta, junto
 * com os dados. Nada é salvo no aparelho nem no banco.
 *
 * Cada frase segue o mesmo caminho da caixa "Lance ou pergunte" (ADR 0019):
 * conversa miúda e continuações são resolvidas aqui; o resto vai para o
 * `useAssistant`, que tenta o core primeiro e só chama a IA se a pessoa ligou.
 */
export function FinancinProvider({
  children,
  useHistory = false,
  plans = false,
}: {
  children: ReactNode
  /** Completa conta e categoria pelo costume; só onde dá para ajustar antes de gravar. */
  useHistory?: boolean
  /** Planos e "e se eu comprar?" (ADR 0046): só onde existem as telas deles. */
  plans?: boolean
}) {
  const ask = useAssistant()
  const answerNow = useAnswerQuestion()
  const gateway = useLedgerGateway()
  const { status, accounts, categories } = useLedgerData()
  const nextId = useRef(0)
  const newId = () => {
    nextId.current += 1
    return `m${String(nextId.current)}`
  }
  const [messages, setMessages] = useState<ChatMessage[]>(() => [
    { id: 'intro', from: 'financin', kind: 'text', text: INTRO, note: null, actions: [] },
  ])
  const [busy, setBusy] = useState(false)
  const [dataVersion, setDataVersion] = useState(0)
  // A última pergunta respondida: base para "e no mês passado?".
  const previous = useRef<Question | null>(null)
  // A pergunta que esperou a pessoa escolher o assunto (ADR 0023): "a minha
  // namorada" logo depois é a resposta dela, não um lançamento.
  const pending = useRef<Question | null>(null)
  /** O último plano de que se falou: "e se eu guardar 500?" é sobre ele. */
  const planId = useRef<string | null>(null)
  const busyRef = useRef(false)

  const push = useCallback((...added: ChatMessage[]) => {
    setMessages((list) => [...list, ...added].slice(-MAX_MESSAGES))
  }, [])

  const update = useCallback((id: string, change: (m: ChatMessage) => ChatMessage) => {
    setMessages((list) => list.map((m) => (m.id === id ? change(m) : m)))
  }, [])

  const reply = useCallback(
    (text: string, note: string | null = null, actions: readonly ChatAction[] = []) => {
      push({ id: newId(), from: 'financin', kind: 'text', text, note, actions })
    },
    [push],
  )

  const showOutcome = useCallback(
    (outcome: AskOutcome) => {
      pending.current = null
      switch (outcome.kind) {
        case 'answer': {
          const { answer } = outcome
          let actions: readonly ChatAction[]
          if (answer.kind === 'clarify' || answer.kind === 'category_not_found') {
            // Pergunta de volta: as opções viram botões e a próxima frase é a resposta.
            pending.current = outcome.question
            actions = answer.kind === 'clarify' ? answer.options : answer.suggestions
          } else {
            planId.current = null
            previous.current = outcome.question
            actions = followUpsFor(outcome.question, answer, {
              today: toLocalDate(new Date()),
              categoryName: categoryLabel(categories),
            })
          }
          reply(outcome.text, answerNote(outcome), actions)
          return
        }
        case 'failure':
          push({
            id: newId(),
            from: 'financin',
            kind: 'text',
            text: outcome.message,
            note: null,
            actions: [],
            ...(outcome.start !== undefined && { start: outcome.start }),
          })
          return
        case 'plan':
          planId.current = outcome.planId
          previous.current = null
          push({
            id: newId(),
            from: 'financin',
            kind: 'text',
            text: outcome.text,
            note: null,
            actions: [],
            links: outcome.links,
          })
          return
        case 'entry':
          push({
            id: newId(),
            from: 'financin',
            kind: 'entry',
            entry: outcome.entry,
            key: crypto.randomUUID(),
            byAi: outcome.byAi,
            status: 'pending',
            error: null,
            savedId: null,
          })
      }
    },
    [categories, push, reply],
  )

  /** Mostra "Pensando…" enquanto a resposta vem; uma de cada vez. */
  const run = useCallback(
    (work: () => Promise<AskOutcome>) => {
      busyRef.current = true
      setBusy(true)
      void work()
        .then(showOutcome, () => {
          reply(LEDGER_ERROR_MESSAGES.unknown)
        })
        .finally(() => {
          busyRef.current = false
          setBusy(false)
        })
    },
    [reply, showOutcome],
  )

  const send = useCallback(
    (raw: string) => {
      const text = raw.trim()
      if (text === '' || busyRef.current) return
      push({ id: newId(), from: 'user', text })

      const talk = smallTalkOf(text)
      if (talk !== null) {
        pending.current = null
        reply(smallTalkReply(talk))
        return
      }
      if (status !== 'ready') {
        reply(LOADING_DATA)
        return
      }
      const waiting = pending.current
      const answered =
        waiting === null ? null : replyToClarify(text, waiting, toLocalDate(new Date()))
      if (answered !== null) {
        run(() => answerNow(answered))
        return
      }
      run(() =>
        ask(text, previous.current, {
          useHistory,
          ...(plans && { plans: { planId: planId.current } }),
        }),
      )
    },
    [ask, answerNow, plans, push, reply, run, status, useHistory],
  )

  const pick = useCallback(
    (messageId: string, index: number) => {
      if (busyRef.current || status !== 'ready') return
      const message = messages.find((m) => m.id === messageId)
      if (message?.from !== 'financin' || message.kind !== 'text') return
      const action = message.actions[index]
      if (action === undefined) return
      // O botão some depois do toque: a escolha vira a mensagem da pessoa.
      update(messageId, (m) =>
        m.from === 'financin' && m.kind === 'text' ? { ...m, actions: [] } : m,
      )
      push({ id: newId(), from: 'user', text: action.label })
      run(() => answerNow(action.question))
    },
    [answerNow, messages, push, run, status, update],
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
        .createTransaction(
          {
            accountId: entry.accountId,
            categoryId: entry.categoryId,
            amountCents: entry.amountCents,
            occurredOn: entry.occurredOn,
            description: entry.description,
          },
          message.key,
        )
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

  const noteSaved = useCallback(
    (messageId: string) => {
      update(messageId, (m) => {
        if (m.from !== 'financin') return m
        return m.kind === 'entry' ? { ...m, status: 'saved', error: null } : { ...m, done: true }
      })
      setDataVersion((v) => v + 1)
    },
    [update],
  )

  const undoEntry = useCallback(
    (messageId: string) => {
      const message = messages.find((m) => m.id === messageId)
      if (message?.from !== 'financin' || message.kind !== 'entry') return
      if (message.status !== 'saved' || message.savedId === null) return
      void gateway.cancelCreate('transaction', message.key).then((outcome) => {
        update(messageId, (m) => {
          if (m.from !== 'financin' || m.kind !== 'entry') return m
          return outcome.ok
            ? { ...m, status: 'discarded', savedId: null, error: null }
            : { ...m, error: LEDGER_ERROR_MESSAGES[outcome.error] }
        })
        if (outcome.ok) setDataVersion((v) => v + 1)
      })
    },
    [gateway, messages, update],
  )

  // Puxa assunto uma vez por sessão, ao abrir o chat com os dados prontos.
  const greeted = useRef(false)
  const greet = useCallback(() => {
    if (greeted.current || status !== 'ready') return
    greeted.current = true
    const today = toLocalDate(new Date())
    void loadDashboard(gateway, { month: monthOf(today), today, accounts, categories }).then(
      (result) => {
        if (!result.ok) return
        const dashboard = result.value
        const opening = pickOpening({
          today,
          spentCents: dashboard.spentCents,
          budgets: dashboard.budgets.map((b) => b.item),
          pace: dashboard.pace,
          forecast: dashboard.forecast,
          categories: dashboard.comparison.map((c) => c.item),
        })
        if (opening === null) return
        const { text, actions } = openingMessage(opening, {
          today,
          money: formatBRL,
          categoryName: categoryLabel(categories),
        })
        const message: ChatMessage = {
          id: newId(),
          from: 'financin',
          kind: 'text',
          text,
          note: null,
          actions,
        }
        // Se a pessoa já mandou algo, o destaque chegaria fora de hora: fica de fora.
        setMessages((list) => (list.some((m) => m.from === 'user') ? list : [...list, message]))
      },
      () => {
        // Sem destaque: a conversa segue com a apresentação de sempre.
      },
    )
  }, [accounts, categories, gateway, status])

  const value = useMemo<FinancinState>(
    () => ({
      messages,
      busy,
      dataVersion,
      send,
      pick,
      greet,
      saveEntry,
      discardEntry,
      noteSaved,
      undoEntry,
    }),
    [messages, busy, dataVersion, send, pick, greet, saveEntry, discardEntry, noteSaved, undoEntry],
  )

  return <FinancinContext value={value}>{children}</FinancinContext>
}
