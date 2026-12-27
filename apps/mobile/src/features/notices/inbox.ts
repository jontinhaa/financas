/**
 * Compras que o banco avisou e a pessoa ainda não lançou nem ignorou. Ficam cifradas no
 * aparelho e somem ao sair da conta; o texto do aviso é descartado assim que é lido (ADR 0050).
 */
import { parseBankNotice, toLocalDate, type BankNotice, type LocalDate } from '@financas/core'
import { useSyncExternalStore } from 'react'

import { sessionStorage } from '../../lib/deviceStorage.ts'
import { phone } from '../../lib/phone.ts'

export interface InboxItem extends BankNotice {
  id: string
  /** Aplicativo que avisou. */
  app: string
  on: LocalDate
  /** Já lançado daqui: some da lista, e o lançamento dele não dá baixa em outro igual. */
  done?: true
  /** A pessoa disse que não é a mesma compra do aviso parecido. */
  apart?: true
}

interface RawNotice {
  id: string
  app: string
  title: string
  text: string
  at: number
}

const NAME = 'compras-do-banco'
const OWNER = 'compras-do-banco-dono'
/** Aviso velho não vira lançamento: a compra já chegou pelo extrato. */
export const NOTICE_DAYS = 30

export function readRaw(raw: readonly RawNotice[]): InboxItem[] {
  return raw.flatMap((n) => {
    const notice = parseBankNotice(n.title, n.text)
    return notice === null
      ? []
      : [{ ...notice, id: n.id, app: n.app, on: toLocalDate(new Date(n.at)) }]
  })
}

let items: readonly InboxItem[] = []
let demo = false
/** A lista guardada já está em `items`: dali em diante, vale a da memória. */
let loaded = false
let queue: Promise<unknown> = Promise.resolve()
const listeners = new Set<() => void>()

function set(next: readonly InboxItem[]) {
  items = next
  for (const listener of listeners) listener()
}

const isItem = (value: unknown): value is InboxItem =>
  typeof value === 'object' && value !== null && 'id' in value && 'cents' in value && 'on' in value

async function saved(): Promise<InboxItem[]> {
  try {
    const value: unknown = JSON.parse((await sessionStorage.getItem(NAME)) ?? '[]')
    return Array.isArray(value) ? value.filter(isItem) : []
  } catch {
    return []
  }
}

/** Traz o que chegou com o app fechado. Só apaga do Android depois de guardar aqui. */
export function collectNotices(owner: string): Promise<unknown> {
  queue = queue
    .then(async () => {
      if (demo || phone === null) return
      const raw = JSON.parse(phone.readNotices()) as RawNotice[]
      const last = await sessionStorage.getItem(OWNER)
      if (last !== owner) await sessionStorage.setItem(OWNER, owner)
      if (last !== null && last !== owner) {
        // Entrou outra pessoa depois que a sessão caiu: nada da anterior fica para ela.
        await sessionStorage.removeItem(NAME)
        phone.dropNotices(raw.map((n) => n.id))
        phone.setNotices(false, [])
        loaded = true
        set([])
        return
      }
      const stored = loaded ? [] : await saved()
      // Ignorou ou lançou enquanto o disco era lido: o que vale é o que está na tela.
      const known = loaded ? items : stored
      const have = new Set(known.map((i) => i.id))
      const oldest = toLocalDate(new Date(Date.now() - NOTICE_DAYS * 86_400_000))
      const next = [...known, ...readRaw(raw).filter((i) => !have.has(i.id))].filter(
        (i) => i.on >= oldest,
      )
      loaded = true
      set(next)
      await sessionStorage.setItem(NAME, JSON.stringify(items))
      phone.dropNotices(raw.map((n) => n.id))
    })
    .catch(() => undefined)
  return queue
}

export function dropFromInbox(id: string): void {
  keep(items.filter((i) => i.id !== id))
}

/** Lançado: fica guardado até vencer, só para a conta de quem já tem lançamento. */
export function finishInInbox(id: string): void {
  keep(items.map((i) => (i.id === id ? { ...i, done: true as const } : i)))
}

export function backToInbox(item: InboxItem): void {
  // Lançado e desfeito: o que estava marcado como lançado dá lugar a este.
  keep([...items.filter((i) => i.id !== item.id), item])
}

/** "São duas": não pergunta de novo. */
export function setApart(id: string): void {
  keep(items.map((i) => (i.id === id ? { ...i, apart: true as const } : i)))
}

function keep(next: readonly InboxItem[]): void {
  set(next)
  if (demo) return
  queue = queue
    .then(() => sessionStorage.setItem(NAME, JSON.stringify(items)))
    .catch(() => undefined)
}

/** Demonstração: dois avisos inventados, para a pessoa ver como fica. */
export function startDemoInbox(): void {
  demo = true
  const at = Date.now()
  set(
    readRaw([
      {
        id: 'demo:1',
        app: 'demo',
        title: 'Compra no crédito aprovada',
        text: 'Compra de R$ 23,90 APROVADA em PADARIA AURORA no cartão final 0000.',
        at,
      },
      {
        id: 'demo:2',
        app: 'demo',
        title: 'Pix enviado',
        text: 'Você enviou um Pix de R$ 40,00 para Ana Exemplo.',
        at,
      },
    ]),
  )
}

/** A sessão caiu sozinha: some da tela, mas segue lendo e guardando para a mesma pessoa. */
export function pauseInbox(): void {
  demo = false
  loaded = false
  set([])
}

/** Saiu da conta: nada desta pessoa fica à espera da próxima. */
export function closeInbox(): void {
  pauseInbox()
  phone?.setNotices(false, [])
}

export function useInbox(): readonly InboxItem[] {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    () => items,
  )
}
