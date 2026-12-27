/**
 * O livro-caixa do app de celular (ADR 0043). Fica na frente do gateway do
 * Supabase e cumpre a mesma porta:
 *
 * - ler: responde na hora com a cópia do aparelho e confere o servidor por trás;
 * - lançar: grava primeiro na fila do aparelho e só então envia. Sem rede, o
 *   lançamento aparece como "aguardando envio" e sobe depois, uma vez só;
 * - o resto (editar, excluir, importar, revisar) pede rede, e diz isso.
 *
 * Tudo no disco passa pelo cofre cifrado que o app entrega em `store`.
 */
import type { BillBook } from '../bills/domain/types.ts'
import type { LedgerGateway } from '../ledger/data/ledgerGateway.ts'
import { fail, ok, type LedgerResult } from '../ledger/domain/errors.ts'
import type { Transaction } from '../ledger/domain/types.ts'
import {
  isPendingId,
  isSameEntry,
  isTemporary,
  pendingKeyOf,
  rowsOf,
  type PendingAction,
  type PendingBillMark,
  type PendingEntry,
  withBillMarks,
} from './queue.ts'
import { newestFirst, replica } from './replica.ts'

export interface LocalStore {
  getItem: (name: string) => Promise<string | null>
  setItem: (name: string, value: string) => Promise<void>
  removeItem: (name: string) => Promise<void>
}

export interface LedgerSyncStatus {
  /** Já existe cópia dos lançamentos neste aparelho. */
  hasCopy: boolean
  /** A última conversa com o servidor falhou por rede. */
  offline: boolean
  syncing: boolean
  /** Quando a cópia foi conferida por último (ISO). */
  syncedAt: string | null
  /** Aguardando envio ou recusados, do mais antigo ao mais novo. */
  pending: readonly PendingEntry[]
  /** Contas marcadas ou desmarcadas aqui que o servidor ainda não sabe. */
  waitingBills: number
}

export interface OfflineLedgerGateway extends LedgerGateway {
  /** Abre a cópia de quem entrou. De outra pessoa, apaga antes. */
  open: (owner: string) => Promise<void>
  /** Busca tudo de novo e envia o que está na fila. */
  sync: () => Promise<LedgerResult<void>>
  /** Só se a última conferência já ficou velha: ao voltar para o app, por exemplo. */
  syncIfStale: () => Promise<void>
  status: () => LedgerSyncStatus
  subscribe: (listener: () => void) => () => void
  /** Tenta de novo um item recusado, sem mudar nada nele. */
  retryPending: (key: string) => Promise<void>
  /**
   * Esconde agora e só exclui de verdade em `commit`. É o que dá tempo ao
   * "Desfazer"; se o app fechar antes, nada foi excluído.
   */
  holdDelete: (ids: readonly string[]) => { undo: () => void }
  /**
   * Apaga do aparelho. `keepQueue`: a sessão caiu sozinha, e o que não subiu
   * espera a mesma pessoa entrar de novo.
   */
  forget: (keepQueue: boolean) => Promise<void>
  /** Quanto se perde ao sair agora: vale mesmo antes de a cópia abrir. */
  countWaiting: () => Promise<number>
}

const COPY = 'fin4n.livro'
const QUEUE = 'fin4n.fila'
const COPY_VERSION = 1
/** Cópia mais nova que isto não é conferida de novo a cada tela. */
const FRESH_MS = 60_000
/** Com a marca igual, só baixa tudo de novo depois disto. */
const FULL_MS = 30 * 60_000
/** O formulário espera a resposta até aqui; depois segue como "aguardando envio". */
const SEND_WAIT_MS = 6_000
const SAVE_DELAY_MS = 700
const RETRY_MS = [5_000, 15_000, 45_000, 120_000]

interface Copy {
  version: number
  owner: string
  syncedAt: string | null
  transactions: Transaction[] | null
  /** Respostas das outras listas, por método e argumentos. */
  lists: Record<string, unknown>
}

interface SavedQueue {
  owner: string
  entries: PendingEntry[]
  bills?: PendingBillMark[]
}

export function createOfflineLedgerGateway({
  remote,
  store,
  onChange,
  now = () => new Date(),
  newKey = () => crypto.randomUUID(),
  sendWaitMs = SEND_WAIT_MS,
}: {
  remote: LedgerGateway
  store: LocalStore
  /** Os dados mudaram sem a tela pedir: servidor trouxe novidade ou a fila andou. */
  onChange: () => void
  now?: () => Date
  newKey?: () => string
  sendWaitMs?: number
}): OfflineLedgerGateway {
  let owner: string | null = null
  let syncedAt: string | null = null
  let server: Transaction[] | null = null
  /** A marca do servidor quando a cópia foi baixada por último, e quando foi isso. */
  let mark: { value: string; at: number } | null = null
  let lists = new Map<string, unknown>()
  /** Listas que precisam voltar ao servidor antes de valer de novo. */
  const outdated = new Set<string>()
  const checkedAt = new Map<string, number>()
  /** Sobe a cada gravação: a lista pedida antes dela pode não ter a mudança. */
  let listWrites = 0
  let queue: PendingEntry[] = []
  /** "Paguei" e "neste mês não tem" ainda sem confirmação do servidor. */
  let billMarks: PendingBillMark[] = []
  const hidden = new Set<string>()
  let offline = false
  /** Sobe a cada mudança local; uma leitura completa que começou antes não vale. */
  let epoch = 0
  let syncing: Promise<LedgerResult<void>> | null = null
  let flushing: Promise<void> | null = null
  let saveTimer: ReturnType<typeof setTimeout> | null = null
  let retryTimer: ReturnType<typeof setTimeout> | null = null
  let retries = 0
  const listeners = new Set<() => void>()
  let snapshot: LedgerSyncStatus | null = null
  let view: Transaction[] | null = null

  // --- avisos -----------------------------------------------------------------
  function touched(dataChanged: boolean): void {
    snapshot = null
    if (dataChanged) {
      view = null
      onChange()
    }
    for (const listener of listeners) listener()
  }

  function heard<T>(result: LedgerResult<T>): LedgerResult<T> {
    const next = result.ok ? false : result.error === 'network' ? true : offline
    if (next !== offline) {
      offline = next
      touched(false)
    }
    return result
  }

  // --- disco ------------------------------------------------------------------
  function saveCopySoon(): void {
    saveTimer ??= setTimeout(() => {
      saveTimer = null
      if (owner === null) return
      const copy: Copy = {
        version: COPY_VERSION,
        owner,
        syncedAt,
        transactions: server,
        lists: Object.fromEntries(lists),
      }
      // Disco cheio não derruba o app: a cópia é só um atalho, a verdade é o servidor.
      void store.setItem(COPY, JSON.stringify(copy)).catch(() => undefined)
    }, SAVE_DELAY_MS)
  }

  async function saveQueue(): Promise<boolean> {
    if (owner === null) return false
    try {
      if (queue.length === 0 && billMarks.length === 0) await store.removeItem(QUEUE)
      else {
        const saved: SavedQueue = { owner, entries: queue, bills: billMarks }
        await store.setItem(QUEUE, JSON.stringify(saved))
      }
      return true
    } catch {
      return false
    }
  }

  async function readJson(name: string): Promise<unknown> {
    try {
      const text = await store.getItem(name)
      return text === null ? null : (JSON.parse(text) as unknown)
    } catch {
      return null
    }
  }

  // --- o que a tela vê ----------------------------------------------------------
  /**
   * Cópia do servidor + fila − excluídos à espera do "Desfazer". O que está na fila
   * e já chegou ao servidor (a resposta se perdeu) vale uma vez só: a da fila, que
   * pode ter sido mudada ou excluída depois.
   */
  function rows(): Transaction[] {
    view ??= newestFirst(
      [
        ...(server ?? []).filter((t) => !queue.some((e) => isSameEntry(t, e))),
        ...queue.filter((e) => !e.cancelled).flatMap(rowsOf),
      ].filter((t) => !hidden.has(t.id)),
    )
    return view
  }

  /**
   * O id de agora: o lançamento pode ter subido com a tela dele aberta, e ela
   * ainda guarda o id da fila.
   */
  function currentId(id: string): string {
    const key = pendingKeyOf(id)
    if (key === null || find(key) !== undefined) return id
    const part = id.split(':')[2]
    const row = server?.find((t) =>
      t.transferId === key
        ? (t.amountCents < 0 ? 'de' : 'para') === part
        : t.installment?.groupId === key && String(t.installment.number) === part,
    )
    return row?.id ?? delivered.get(key) ?? id
  }

  function changeServer(change: (rows: Transaction[]) => Transaction[]): void {
    epoch += 1
    // A marca era de antes desta mudança. Sem apagar, criar aqui e excluir em outro lugar dá
    // a mesma contagem, e a cópia passaria por atualizada.
    mark = null
    if (server !== null) server = change(server)
    saveCopySoon()
    touched(true)
  }

  // --- leitura ------------------------------------------------------------------
  /** Lançamentos: da cópia, se houver. Na primeira vez, do servidor, enquanto a cópia vem. */
  function fromCopy<T>(
    compute: (rows: Transaction[]) => T,
    direct: () => Promise<LedgerResult<T>>,
  ): Promise<LedgerResult<T>> {
    void syncIfStale()
    if (server !== null) return Promise.resolve(ok(compute(rows())))
    if (queue.length === 0) return direct().then(heard)
    // Há lançamento só no aparelho: espera a cópia para o número sair completo.
    return sync().then((result) => (result.ok ? ok(compute(rows())) : result))
  }

  /** Listas pequenas: a guardada na hora, conferindo por trás; depois de gravar, a do servidor. */
  async function list<T>(
    name: string,
    args: readonly unknown[],
    direct: () => Promise<LedgerResult<T>>,
  ): Promise<LedgerResult<T>> {
    const key = `${name}:${JSON.stringify(args)}`
    const saved = lists.has(key) ? { ok: true as const, value: lists.get(key) as T } : null
    const refresh = async (): Promise<LedgerResult<T>> => {
      const mine = owner
      const started = listWrites
      const result = heard(await direct())
      if (!result.ok || mine !== owner) return result
      // Gravou enquanto a lista vinha: esta pode ser de antes. Pede outra.
      if (started !== listWrites) return refresh()
      outdated.delete(key)
      checkedAt.set(key, now().getTime())
      const changed = JSON.stringify(lists.get(key)) !== JSON.stringify(result.value)
      if (changed) {
        lists.set(key, result.value)
        saveCopySoon()
      }
      return result
    }
    if (saved === null || outdated.has(key)) {
      const before = JSON.stringify(lists.get(key))
      const result = await refresh()
      // Sem rede, o último que se sabe vale mais que um erro.
      if (!result.ok && saved !== null && isTemporary(result.error)) return saved
      if (saved !== null && result.ok && before !== JSON.stringify(result.value)) touched(true)
      return result
    }
    if (now().getTime() - (checkedAt.get(key) ?? 0) > FRESH_MS) {
      checkedAt.set(key, now().getTime())
      const before = JSON.stringify(saved.value)
      void refresh().then((result) => {
        if (result.ok && JSON.stringify(result.value) !== before) touched(true)
        // Falhou: a próxima tela tenta de novo.
        if (!result.ok) checkedAt.delete(key)
      })
    }
    return saved
  }

  /** Resposta perdida: pergunta ao servidor quais itens da fila ele já tem. */
  async function noteArrivals(): Promise<LedgerResult<void>> {
    const keys = queue
      .filter((e) => e.action.kind === 'transaction' && e.attempts > 0 && e.serverId === undefined)
      .map((e) => e.key)
    if (keys.length === 0) return ok(undefined)
    const found = heard(await remote.listCreated(keys))
    if (!found.ok) return found
    if (found.value.length === 0) return ok(undefined)
    for (const { key, id } of found.value) replaceEntry(key, { serverId: id })
    await saveQueue()
    view = null
    return ok(undefined)
  }

  function sync(onlyIfChanged = false): Promise<LedgerResult<void>> {
    syncing ??= (async () => {
      touched(false)
      try {
        const mine = owner
        for (;;) {
          const started = epoch
          // Lida antes da lista: o que mudar no meio faz a próxima conferência baixar de novo.
          const seen = heard(await remote.getLedgerMark())
          if (mine !== owner) return fail('unknown')
          if (!seen.ok && seen.error === 'network') return seen
          if (
            onlyIfChanged &&
            seen.ok &&
            server !== null &&
            mark?.value === seen.value &&
            now().getTime() - mark.at < FULL_MS
          ) {
            syncedAt = now().toISOString()
            break
          }
          const all = heard(await remote.listTransactionsBetween('2000-01-01', '9999-12-31'))
          if (mine !== owner) return fail('unknown')
          if (!all.ok) return all
          // Alguém gravou enquanto a lista vinha: ela pode não ter a mudança.
          if (started !== epoch) continue
          const known = await noteArrivals()
          if (mine !== owner) return fail('unknown')
          if (!known.ok) return known
          if (started !== epoch) continue
          const changed = JSON.stringify(server) !== JSON.stringify(all.value)
          server = all.value
          mark = seen.ok ? { value: seen.value, at: now().getTime() } : null
          syncedAt = now().toISOString()
          saveCopySoon()
          if (changed) touched(true)
          break
        }
        return ok(undefined)
      } finally {
        syncing = null
        touched(false)
      }
    })()
    const running = syncing
    void running.then((result) => {
      if (result.ok) void flush()
    })
    return running
  }

  async function syncIfStale(): Promise<void> {
    if (syncing !== null || owner === null) return
    const age = syncedAt === null ? Infinity : now().getTime() - Date.parse(syncedAt)
    if (age >= 0 && age < FRESH_MS) {
      // A cópia está em dia, mas o que ficou na fila não espera ela envelhecer.
      if (retryTimer === null && isWaiting()) void flush()
      return
    }
    // Sem rede, não martela o servidor a cada tela: quem tenta de novo é o relógio.
    if (offline && retryTimer !== null) return
    const result = await sync(true)
    if (!result.ok) scheduleRetry()
  }

  // --- fila ---------------------------------------------------------------------
  function scheduleRetry(): void {
    if (retryTimer !== null || owner === null) return
    const wait = RETRY_MS[Math.min(retries, RETRY_MS.length - 1)] ?? 120_000
    retries += 1
    retryTimer = setTimeout(() => {
      retryTimer = null
      void sync().then((result) => {
        if (!result.ok) scheduleRetry()
      })
    }, wait)
  }

  function replaceEntry(key: string, change: Partial<PendingEntry>): void {
    queue = queue.map((e) => (e.key === key ? { ...e, ...change } : e))
  }

  const isWaiting = () =>
    billMarks.length > 0 || queue.some((e) => e.refused === null || e.cancelled)

  const find = (key: string) => queue.find((e) => e.key === key)

  async function drop(key: string): Promise<void> {
    queue = queue.filter((e) => e.key !== key)
    await saveQueue()
  }

  /** O "Desfazer" escondeu pelo id da fila: continua escondido com o id novo. */
  function keepHidden(entry: PendingEntry): void {
    for (const row of rowsOf(entry)) if (hidden.has(row.id)) hidden.add(currentId(row.id))
  }

  const inFlight = new Map<string, Promise<LedgerResult<string | null>>>()
  /** Chave → id no servidor, para quem perguntar logo depois de o item subir. */
  const delivered = new Map<string, string>()

  /** Um envio por item de cada vez. Devolve o id que ficou no servidor (só no lançamento comum). */
  function send(key: string): Promise<LedgerResult<string | null>> {
    const running = inFlight.get(key)
    if (running !== undefined) return running
    const started = deliver(key).finally(() => inFlight.delete(key))
    inFlight.set(key, started)
    return started
  }

  /** Repete enquanto a pessoa mudar o item no meio do caminho. */
  async function deliver(key: string): Promise<LedgerResult<string | null>> {
    for (;;) {
      const result = await deliverOnce(key)
      if (result !== 'changed') return result
    }
  }

  async function deliverOnce(key: string): Promise<LedgerResult<string | null> | 'changed'> {
    const entry = find(key)
    if (entry === undefined) return ok(null)
    const mine = owner
    replaceEntry(key, { attempts: entry.attempts + 1 })
    // Antes de sair: se o app morrer agora, a próxima abertura sabe que pode ter chegado.
    await saveQueue()

    const { action } = entry
    let id: string | null = null
    if (!entry.cancelled) {
      const created = heard(await create(action, key))
      if (mine !== owner) return fail('unknown')
      if (!created.ok) {
        if (!isTemporary(created.error)) replaceEntry(key, { refused: created.error })
        await saveQueue()
        touched(true)
        return created
      }
      id = created.value.id
      if (id !== null) replaceEntry(key, { serverId: id })
      if (action.kind === 'transaction' && created.value.row !== null) {
        const fixed = await alignTransaction(created.value.row, action)
        if (!fixed.ok) return fixed
      }
    }
    // Excluído enquanto subia, ou antes de confirmar: garante que não ficou lá.
    if (find(key)?.cancelled === true) {
      const removed = heard(await remote.cancelCreate(action.kind, key))
      if (mine !== owner) return fail('unknown')
      if (!removed.ok) return removed
      const now = find(key)
      // O mesmo formulário foi enviado de novo enquanto excluía.
      if (now?.cancelled === false) return 'changed'
      const gone = now ?? entry
      queue = queue.filter((e) => e.key !== key)
      changeServer((all) => all.filter((t) => !isSameEntry(t, gone)))
      await saveQueue()
      return ok(null)
    }
    // Mudou enquanto subia: vai de novo, com a versão nova.
    if (find(key)?.action !== action) return 'changed'

    let saved = await readBack(action, key, id)
    if (mine !== owner) return fail('unknown')
    const dropped = find(key)?.dropped
    if (dropped !== undefined && dropped.length > 0) {
      // Sem saber quais linhas são, não dá para tirar as parcelas excluídas aqui.
      if (saved === null) return fail('network')
      for (const row of saved.filter((t) => dropped.includes(t.installment?.number ?? 0))) {
        const removed = heard(await remote.deleteTransaction(row.id))
        if (mine !== owner) return fail('unknown')
        if (!removed.ok && removed.error !== 'not_found') return removed
      }
      saved = saved.filter((t) => !dropped.includes(t.installment?.number ?? 0))
    }
    // Mudou ou foi excluído enquanto a leitura voltava.
    const last = find(key)
    if (last === undefined || last.cancelled || last.action !== action) return 'changed'
    if (last.dropped !== dropped) return 'changed'
    if (id !== null) {
      delivered.set(key, id)
      billMarks = billMarks.map((m) =>
        m.payment !== null && m.payment.transactionId === rowsOf(last)[0]?.id
          ? { ...m, payment: { ...m.payment, transactionId: id } }
          : m,
      )
    }
    // Sai da fila e entra na cópia de uma vez: ninguém vê o meio do caminho.
    queue = queue.filter((e) => e.key !== key)
    if (saved === null) {
      // Gravou, mas a leitura falhou: a próxima conferência traz.
      epoch += 1
      syncedAt = null
      touched(true)
    } else {
      // A cópia pode já ter a compra inteira, com a parcela que acabou de sair.
      changeServer((all) => [
        ...all.filter((t) => !isSameEntry(t, last) && !saved.some((s) => s.id === t.id)),
        ...saved,
      ])
    }
    keepHidden(last)
    await saveQueue()
    return ok(id)
  }

  async function create(
    action: PendingAction,
    key: string,
  ): Promise<LedgerResult<{ id: string | null; row: Transaction | null }>> {
    if (action.kind === 'transaction') {
      const result = await remote.createTransaction(action.input, key)
      return result.ok ? ok({ id: result.value.id, row: result.value }) : result
    }
    const result =
      action.kind === 'transfer'
        ? await remote.createTransfer(action.input, key)
        : await remote.createInstallmentPurchase(action.input, key)
    return result.ok ? ok({ id: null, row: null }) : result
  }

  /** A mesma chave já tinha gravado outra versão (editou depois de uma falha): acerta. */
  async function alignTransaction(
    row: Transaction,
    action: Extract<PendingAction, { kind: 'transaction' }>,
  ): Promise<LedgerResult<void>> {
    const { input, tagIds } = action
    if (
      row.accountId !== input.accountId ||
      row.categoryId !== input.categoryId ||
      row.amountCents !== input.amountCents ||
      row.occurredOn !== input.occurredOn ||
      row.description !== input.description
    ) {
      const updated = heard(await remote.updateTransaction(row.id, input))
      if (!updated.ok) return updated
    }
    if ([...row.tagIds].sort().join() !== [...tagIds].sort().join()) {
      return heard(await remote.setTransactionTags(row.id, tagIds))
    }
    return ok(undefined)
  }

  async function readBack(
    action: PendingAction,
    key: string,
    id: string | null,
  ): Promise<Transaction[] | null> {
    if (id !== null) {
      const row = await remote.getTransaction(id)
      return row.ok ? [row.value] : null
    }
    const accounts =
      action.kind === 'transfer'
        ? [action.input.fromAccountId, action.input.toAccountId]
        : action.kind === 'installments'
          ? [action.input.accountId]
          : []
    const all = await remote.listAccountTransactions(accounts)
    return all.ok
      ? all.value.filter(
          (t) => (action.kind === 'transfer' ? t.transferId : t.installment?.groupId) === key,
        )
      : null
  }

  function flush(): Promise<void> {
    // O `finally` fica fora: com a fila vazia, o corpo termina antes da atribuição.
    flushing ??= (async () => {
      for (const { key, refused, cancelled } of [...queue]) {
        if (refused !== null && !cancelled) continue
        const result = await send(key)
        // Sem rede para um, sem rede para todos.
        if (!result.ok && result.error === 'network') break
      }
      for (const mark of [...billMarks]) {
        const result = await sendBillMark(mark)
        if (!result.ok && isTemporary(result.error)) break
      }
      if (isWaiting()) scheduleRetry()
      else retries = 0
    })().finally(() => {
      flushing = null
    })
    return flushing
  }

  /** A tela espera a resposta só até aqui; o envio segue por trás. */
  async function inTime<T>(sending: Promise<LedgerResult<T>>): Promise<LedgerResult<T>> {
    let timer: ReturnType<typeof setTimeout> | undefined
    const late = new Promise<LedgerResult<never>>((resolve) => {
      timer = setTimeout(() => {
        resolve(fail('network'))
      }, sendWaitMs)
    })
    const result = await Promise.race([sending, late])
    clearTimeout(timer)
    return result
  }

  /**
   * Põe na fila, tenta mandar na hora e devolve o que a tela deve mostrar. Só
   * volta erro quando o servidor recusou o conteúdo: aí o item sai da fila e a
   * pessoa corrige no formulário, que continua aberto.
   */
  async function enqueue(action: PendingAction, key: string): Promise<LedgerResult<string | null>> {
    if (find(key) === undefined) {
      queue = [
        ...queue,
        {
          key,
          action,
          createdAt: now().toISOString(),
          attempts: 0,
          refused: null,
          cancelled: false,
        },
      ]
    } else {
      // Mesmo formulário, enviado de novo depois de um erro.
      replaceEntry(key, { action, refused: null, cancelled: false, dropped: [] })
    }
    const stored = await saveQueue()
    touched(true)
    const result = await inTime(send(key))
    if (result.ok) return result
    if (isTemporary(result.error)) {
      // Nem o aparelho conseguiu guardar: melhor dizer do que prometer.
      if (!stored) return result
      scheduleRetry()
      return ok(null)
    }
    await drop(key)
    touched(true)
    return result
  }

  async function cancel(key: string): Promise<LedgerResult<void>> {
    const entry = find(key)
    if (entry === undefined) return fail('not_found')
    // O gasto que pagava a conta não existe mais: ela volta a ficar em aberto.
    const paid = rowsOf(entry).map((t) => t.id)
    // Sem o "paguei" que esperava o envio, e sem o antigo que ele tinha trocado.
    billMarks = billMarks.map((m) =>
      paid.includes(m.payment?.transactionId ?? '') ? { ...m, payment: null } : m,
    )
    if (entry.attempts === 0 && !inFlight.has(key)) {
      await drop(key)
    } else {
      replaceEntry(key, { cancelled: true, refused: null })
      await saveQueue()
      void flush()
    }
    touched(true)
    return ok(undefined)
  }

  /** "Só esta parcela" de uma compra que ainda não subiu: as outras continuam. */
  async function dropParcel(entry: PendingEntry, number: number): Promise<LedgerResult<void>> {
    const dropped = [...new Set([...(entry.dropped ?? []), number])]
    if (rowsOf({ ...entry, dropped }).length === 0) return cancel(entry.key)
    replaceEntry(entry.key, { dropped })
    await saveQueue()
    touched(true)
    if (entry.attempts > 0) void flush()
    return ok(undefined)
  }

  // --- contas marcadas sem internet ----------------------------------------------
  const BOOK = 'getBillBook:[]'
  /** Um de cada vez e na ordem: o "desfazer" não chega antes do "paguei". */
  let billLine: Promise<unknown> = Promise.resolve()

  function sendBillMark(mark: PendingBillMark): Promise<LedgerResult<void>> {
    const turn = billLine.then(() => deliverBillMark(mark))
    billLine = turn.catch(() => undefined)
    return turn
  }

  async function deliverBillMark(mark: PendingBillMark): Promise<LedgerResult<void>> {
    // O gasto subiu ou a pessoa mudou de ideia: vale a marca de agora.
    const latest = billMarks.find((m) => m.billId === mark.billId && m.dueOn === mark.dueOn)
    if (latest === undefined) return ok(undefined)
    const mine = owner
    const { payment } = latest
    let result: LedgerResult<void>
    if (payment === null) {
      result = heard(await remote.deleteBillPayment(latest.billId, latest.dueOn))
    } else {
      const id = payment.transactionId === null ? null : currentId(payment.transactionId)
      const key = id === null ? null : pendingKeyOf(id)
      // O gasto vai primeiro: sem ele no servidor, a conta não teria a que se ligar.
      if (key !== null && find(key)?.refused === null) return fail('network')
      result = heard(
        await remote.saveBillPayment({ ...payment, transactionId: key === null ? id : null }),
      )
    }
    if (mine !== owner) return fail('unknown')
    if (!result.ok && isTemporary(result.error)) return result
    // Recusado (a conta foi excluída em outro lugar): não adianta insistir.
    if (billMarks.includes(latest)) billMarks = billMarks.filter((m) => m !== latest)
    const book = lists.get(BOOK) as BillBook | undefined
    if (result.ok && book !== undefined) lists.set(BOOK, withBillMarks(book, [latest]))
    markListsOutdated()
    saveCopySoon()
    await saveQueue()
    touched(true)
    return result
  }

  async function markBill(mark: PendingBillMark): Promise<LedgerResult<void>> {
    billMarks = [
      ...billMarks.filter((m) => m.billId !== mark.billId || m.dueOn !== mark.dueOn),
      mark,
    ]
    const stored = await saveQueue()
    touched(true)
    const result = await inTime(sendBillMark(mark))
    if (result.ok || !isTemporary(result.error)) return result
    if (!stored) {
      billMarks = billMarks.filter((m) => m !== mark)
      return result
    }
    scheduleRetry()
    return ok(undefined)
  }

  // --- gravações que pedem rede ---------------------------------------------------
  /** Mexeu em mais de um lançamento de um jeito que só o servidor sabe: lê de novo. */
  async function andResync<T>(run: () => Promise<LedgerResult<T>>): Promise<LedgerResult<T>> {
    const result = heard(await run())
    epoch += 1
    if (result.ok) await sync()
    markListsOutdated()
    return result
  }

  function markListsOutdated(): void {
    listWrites += 1
    for (const key of lists.keys()) outdated.add(key)
  }

  async function andRefreshLists<T>(run: () => Promise<LedgerResult<T>>): Promise<LedgerResult<T>> {
    const result = heard(await run())
    markListsOutdated()
    return result
  }

  function holdDelete(ids: readonly string[]) {
    for (const id of ids) hidden.add(id)
    touched(true)
    return {
      undo: () => {
        for (const id of ids) {
          hidden.delete(id)
          hidden.delete(currentId(id))
        }
        touched(true)
      },
    }
  }

  const api: OfflineLedgerGateway = {
    async open(nextOwner) {
      if (owner === nextOwner) return
      const [copy, saved] = (await Promise.all([readJson(COPY), readJson(QUEUE)])) as [
        Copy | null,
        SavedQueue | null,
      ]
      const mine = copy?.owner === nextOwner && copy.version === COPY_VERSION ? copy : null
      if (mine === null) await store.removeItem(COPY).catch(() => undefined)
      if (saved !== null && saved.owner !== nextOwner) {
        await store.removeItem(QUEUE).catch(() => undefined)
      }
      owner = nextOwner
      server = mine?.transactions ?? null
      mark = null
      syncedAt = mine?.syncedAt ?? null
      lists = new Map(Object.entries(mine?.lists ?? {}))
      queue = saved?.owner === nextOwner ? saved.entries : []
      billMarks = saved?.owner === nextOwner ? (saved.bills ?? []) : []
      outdated.clear()
      checkedAt.clear()
      hidden.clear()
      epoch += 1
      retries = 0
      touched(true)
    },
    sync: () => sync(),
    syncIfStale,
    status: () =>
      (snapshot ??= {
        hasCopy: server !== null,
        offline,
        syncing: syncing !== null,
        syncedAt,
        pending: queue.filter((e) => !e.cancelled),
        waitingBills: billMarks.length,
      }),
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    async retryPending(key) {
      replaceEntry(key, { refused: null })
      touched(false)
      await send(key)
    },
    holdDelete,
    async forget(keepQueue) {
      if (saveTimer !== null) clearTimeout(saveTimer)
      if (retryTimer !== null) clearTimeout(retryTimer)
      saveTimer = null
      retryTimer = null
      owner = null
      server = null
      mark = null
      syncedAt = null
      lists = new Map()
      queue = []
      billMarks = []
      outdated.clear()
      checkedAt.clear()
      hidden.clear()
      epoch += 1
      offline = false
      touched(true)
      await store.removeItem(COPY)
      if (!keepQueue) await store.removeItem(QUEUE)
    },
    async countWaiting() {
      const saved = owner === null ? ((await readJson(QUEUE)) as SavedQueue | null) : null
      const entries = saved?.entries ?? queue
      return entries.filter((e) => !e.cancelled).length + (saved?.bills ?? billMarks).length
    },

    // --- lançamentos: leitura -----------------------------------------------------
    listMonthTransactions: (month) =>
      fromCopy(
        (all) => replica.month(all, month),
        () => remote.listMonthTransactions(month),
      ),
    listRecentTransactions: (limit, until) =>
      fromCopy(
        (all) => replica.recent(all, limit, until),
        () => remote.listRecentTransactions(limit, until),
      ),
    getLedgerMark: () => remote.getLedgerMark(),
    listCreated: (keys) => remote.listCreated(keys),
    getTransaction: async (asked) => {
      const id = currentId(asked)
      const found = rows().find((t) => t.id === id)
      if (found !== undefined) return ok({ ...found })
      return isPendingId(id) ? fail('not_found') : heard(await remote.getTransaction(id))
    },
    listAllAmounts: (until) =>
      fromCopy(
        (all) => replica.amounts(all, until),
        () => remote.listAllAmounts(until),
      ),
    listAccountTransactions: (ids) =>
      fromCopy(
        (all) => replica.ofAccounts(all, ids),
        () => remote.listAccountTransactions(ids),
      ),
    listPendingReview: () => fromCopy(replica.pendingReview, () => remote.listPendingReview()),
    countPendingReview: () =>
      fromCopy(
        (all) => replica.pendingReview(all).length,
        () => remote.countPendingReview(),
      ),
    listManualTransactions: (ids, from, to) =>
      fromCopy(
        (all) => replica.manual(all, ids, from, to),
        () => remote.listManualTransactions(ids, from, to),
      ),
    listTransactionsBetween: (first, until) =>
      fromCopy(
        (all) => replica.between(all, first, until),
        () => remote.listTransactionsBetween(first, until),
      ),
    listTransactionsByIds: (ids) =>
      fromCopy(
        (all) => replica.byIds(all, ids),
        () => remote.listTransactionsByIds(ids),
      ),
    firstTransactionDate: () => fromCopy(replica.firstDate, () => remote.firstTransactionDate()),
    listInsightRows: () => fromCopy(replica.insightRows, () => remote.listInsightRows()),

    // --- lançamentos: criar pela fila -----------------------------------------------
    async createTransaction(input, key = newKey()) {
      const result = await enqueue({ kind: 'transaction', input, tagIds: [] }, key)
      if (!result.ok) return result
      const entry = find(key)
      const id = result.value ?? delivered.get(key) ?? null
      const row =
        rows().find((t) => t.id === id) ?? (entry === undefined ? undefined : rowsOf(entry)[0])
      if (row !== undefined) return ok({ ...row })
      // Subiu, mas ainda não há cópia aqui (primeira abertura).
      return id === null ? fail('unknown') : remote.getTransaction(id)
    },
    async createInstallmentPurchase(input, key = newKey()) {
      const result = await enqueue({ kind: 'installments', input }, key)
      return result.ok ? ok(key) : result
    },
    async createTransfer(input, key = newKey()) {
      const result = await enqueue({ kind: 'transfer', input }, key)
      return result.ok ? ok(key) : result
    },
    async cancelCreate(kind, key) {
      return find(key) === undefined ? andResync(() => remote.cancelCreate(kind, key)) : cancel(key)
    },

    // --- lançamentos: mudar -------------------------------------------------------------
    async updateTransaction(asked, input) {
      const id = currentId(asked)
      const key = pendingKeyOf(id)
      if (key === null) {
        const result = heard(await remote.updateTransaction(id, input))
        if (result.ok) changeServer((all) => all.map((t) => (t.id === id ? { ...t, ...input } : t)))
        return result
      }
      const entry = find(key)
      if (entry?.action.kind !== 'transaction') return fail('not_found')
      replaceEntry(key, { action: { ...entry.action, input }, refused: null })
      await saveQueue()
      touched(true)
      void flush()
      return ok(undefined)
    },
    async deleteTransaction(asked) {
      const id = currentId(asked)
      const key = pendingKeyOf(id)
      const waiting = key === null ? undefined : find(key)
      if (waiting?.action.kind === 'installments') {
        return dropParcel(waiting, Number(id.split(':')[2]))
      }
      if (key !== null) return cancel(key)
      const target = server?.find((t) => t.id === id)
      const result = heard(await remote.deleteTransaction(id))
      // A resposta se perdeu: pode ter excluído. A próxima conferência baixa de novo.
      if (!result.ok) mark = null
      if (result.ok) {
        billMarks = billMarks.map((m) =>
          m.payment?.transactionId === id ? { ...m, payment: null } : m,
        )
        // O banco leva a outra perna da transferência junto.
        const transferId = target?.transferId ?? null
        changeServer((all) =>
          all.filter((t) => t.id !== id && (transferId === null || t.transferId !== transferId)),
        )
        markListsOutdated()
      }
      return result
    },
    async deleteInstallmentGroup(groupId) {
      if (find(groupId) !== undefined) return cancel(groupId)
      const result = heard(await remote.deleteInstallmentGroup(groupId))
      if (result.ok) {
        changeServer((all) => all.filter((t) => t.installment?.groupId !== groupId))
        markListsOutdated()
      }
      return result
    },
    async setTransactionTags(asked, tagIds) {
      const id = currentId(asked)
      const key = pendingKeyOf(id)
      if (key === null) {
        const result = heard(await remote.setTransactionTags(id, tagIds))
        if (result.ok) {
          changeServer((all) => all.map((t) => (t.id === id ? { ...t, tagIds: [...tagIds] } : t)))
        }
        return result
      }
      const entry = find(key)
      if (entry?.action.kind !== 'transaction') return fail('not_found')
      replaceEntry(key, { action: { ...entry.action, tagIds: [...tagIds] } })
      await saveQueue()
      touched(true)
      void flush()
      return ok(undefined)
    },
    importTransactions: (accountId, format, input) =>
      andResync(() => remote.importTransactions(accountId, format, input)),
    deleteImport: (id) => andResync(() => remote.deleteImport(id)),
    confirmReview: (items) => andResync(() => remote.confirmReview(items)),
    mergeDuplicate: (importedId, manualId, categoryId) =>
      andResync(() => remote.mergeDuplicate(importedId, manualId, categoryId)),
    pairAsTransfer: (firstId, secondId) =>
      andResync(() => remote.pairAsTransfer(firstId, secondId)),
    getInvoiceLeftovers: () => list('getInvoiceLeftovers', [], () => remote.getInvoiceLeftovers()),
    settleInvoiceLine: (line, answer, twinId) =>
      andResync(() => remote.settleInvoiceLine(line, answer, twinId)),
    checkInvoice: (msg) => andRefreshLists(() => remote.checkInvoice(msg)),
    markCardPayment: (importedId, fromAccountId) =>
      andResync(() => remote.markCardPayment(importedId, fromAccountId)),

    // --- listas -------------------------------------------------------------------------
    listAccounts: () => list('listAccounts', [], () => remote.listAccounts()),
    listCategories: () => list('listCategories', [], () => remote.listCategories()),
    listTags: () => list('listTags', [], () => remote.listTags()),
    listImports: () => list('listImports', [], () => remote.listImports()),
    listRules: () => list('listRules', [], () => remote.listRules()),
    listBudgets: () => list('listBudgets', [], () => remote.listBudgets()),
    listReimbursements: () => list('listReimbursements', [], () => remote.listReimbursements()),
    getPlanBook: () => list('getPlanBook', [], () => remote.getPlanBook()),
    getBillBook: async () => {
      const book = await list('getBillBook', [], () => remote.getBillBook())
      return book.ok ? ok(withBillMarks(book.value, billMarks)) : book
    },
    listWishes: () => list('listWishes', [], () => remote.listWishes()),
    listSeriesDecisions: () => list('listSeriesDecisions', [], () => remote.listSeriesDecisions()),
    hashSeriesKey: (key) => list('hashSeriesKey', [key], () => remote.hashSeriesKey(key)),
    listAlerts: (limit) => list('listAlerts', [limit], () => remote.listAlerts(limit)),
    countUnreadAlerts: () => list('countUnreadAlerts', [], () => remote.countUnreadAlerts()),
    listMonitors: () => list('listMonitors', [], () => remote.listMonitors()),
    // O vínculo muda lá no Telegram, não aqui: a cópia só serve sem internet.
    getTelegramLink: () => {
      outdated.add('getTelegramLink:[]')
      return list('getTelegramLink', [], () => remote.getTelegramLink())
    },
    getAiEnabled: (kind = 'ai_processing') =>
      list('getAiEnabled', [kind], () => remote.getAiEnabled(kind)),
    getPixProfile: () => list('getPixProfile', [], () => remote.getPixProfile()),
    listGoals: () => list('listGoals', [], () => remote.listGoals()),
    listGoalAllocations: () => list('listGoalAllocations', [], () => remote.listGoalAllocations()),
    getGoalAllocation: (month) =>
      list('getGoalAllocation', [month], () => remote.getGoalAllocation(month)),
    getMonthFocus: (month) => list('getMonthFocus', [month], () => remote.getMonthFocus(month)),

    // --- o resto grava direto -------------------------------------------------------------
    interpretWithAi: async (task, text) => heard(await remote.interpretWithAi(task, text)),
    createAccount: (input) => andRefreshLists(() => remote.createAccount(input)),
    updateAccount: (id, input) => andRefreshLists(() => remote.updateAccount(id, input)),
    setAccountArchived: (id, archived) =>
      andRefreshLists(() => remote.setAccountArchived(id, archived)),
    deleteAccount: (id) => andRefreshLists(() => remote.deleteAccount(id)),
    createCategory: (input) => andRefreshLists(() => remote.createCategory(input)),
    updateCategory: (id, input) => andRefreshLists(() => remote.updateCategory(id, input)),
    setCategoryArchived: (id, archived) =>
      andRefreshLists(() => remote.setCategoryArchived(id, archived)),
    learnRules: (lessons) => andRefreshLists(() => remote.learnRules(lessons)),
    updateRule: (id, categoryId) => andRefreshLists(() => remote.updateRule(id, categoryId)),
    deleteRule: (id) => andRefreshLists(() => remote.deleteRule(id)),
    createTag: (name) => andRefreshLists(() => remote.createTag(name)),
    // Tirar a tag muda os lançamentos que a usavam.
    deleteTag: (id) => andResync(() => remote.deleteTag(id)),
    setBudget: (categoryId, month, cents) =>
      andRefreshLists(() => remote.setBudget(categoryId, month, cents)),
    setBudgets: (month, items) => andRefreshLists(() => remote.setBudgets(month, items)),
    createReimbursement: (input) =>
      andRefreshLists(() =>
        remote.createReimbursement({
          ...input,
          expenseTransactionId: currentId(input.expenseTransactionId),
        }),
      ),
    settleReimbursement: (id, settlement) =>
      andRefreshLists(() => remote.settleReimbursement(id, settlement)),
    receiveReimbursementPart: (id, expected, received, settlement) =>
      andRefreshLists(() => remote.receiveReimbursementPart(id, expected, received, settlement)),
    reopenReimbursement: (id) => andRefreshLists(() => remote.reopenReimbursement(id)),
    deleteReimbursement: (id) => andRefreshLists(() => remote.deleteReimbursement(id)),
    createPlan: (wish, fields) => andRefreshLists(() => remote.createPlan(wish, fields)),
    updatePlan: (wish, fields) => andRefreshLists(() => remote.updatePlan(wish, fields)),
    addPlanDeposit: (deposit) => andRefreshLists(() => remote.addPlanDeposit(deposit)),
    deletePlanDeposit: (id) => andRefreshLists(() => remote.deletePlanDeposit(id)),
    savePlanSettings: (settings) => andRefreshLists(() => remote.savePlanSettings(settings)),
    savePlanSnapshot: (wishId, snapshot) =>
      andRefreshLists(() => remote.savePlanSnapshot(wishId, snapshot)),
    saveBill: (bill) => andRefreshLists(() => remote.saveBill(bill)),
    async deleteBill(id) {
      const result = await andRefreshLists(() => remote.deleteBill(id))
      if (result.ok) billMarks = billMarks.filter((m) => m.billId !== id)
      return result
    },
    saveBillPayment: (payment) =>
      markBill({ billId: payment.billId, dueOn: payment.dueOn, payment: { ...payment } }),
    deleteBillPayment: (billId, dueOn) => markBill({ billId, dueOn, payment: null }),
    createWish: (input) => andRefreshLists(() => remote.createWish(input)),
    setWishStatus: (id, status) => andRefreshLists(() => remote.setWishStatus(id, status)),
    deleteWish: (id) => andRefreshLists(() => remote.deleteWish(id)),
    createSeriesDecision: (input) => andRefreshLists(() => remote.createSeriesDecision(input)),
    deleteSeriesDecision: (id) => andRefreshLists(() => remote.deleteSeriesDecision(id)),
    markAlertsRead: (ids) => andRefreshLists(() => remote.markAlertsRead(ids)),
    dismissAlert: (id) => andRefreshLists(() => remote.dismissAlert(id)),
    setMonitorEnabled: (id, enabled) =>
      andRefreshLists(() => remote.setMonitorEnabled(id, enabled)),
    setMonitorChannel: (id, channel) =>
      andRefreshLists(() => remote.setMonitorChannel(id, channel)),
    createTelegramLinkToken: () => andRefreshLists(() => remote.createTelegramLinkToken()),
    unlinkTelegram: () => andRefreshLists(() => remote.unlinkTelegram()),
    setTelegramQuietHours: (start, end) =>
      andRefreshLists(() => remote.setTelegramQuietHours(start, end)),
    setAiEnabled: (enabled, policy, kind) =>
      andRefreshLists(() => remote.setAiEnabled(enabled, policy, kind)),
    setPixProfile: (profile) => andRefreshLists(() => remote.setPixProfile(profile)),
    createGoal: (name) => andRefreshLists(() => remote.createGoal(name)),
    updateGoal: (id, change) => andRefreshLists(() => remote.updateGoal(id, change)),
    setMonthGoal: (goalId, month, cents) =>
      andRefreshLists(() => remote.setMonthGoal(goalId, month, cents)),
    deleteGoalAllocation: (id) => andRefreshLists(() => remote.deleteGoalAllocation(id)),
    setMonthFocus: (month, categoryId, count) =>
      andRefreshLists(() => remote.setMonthFocus(month, categoryId, count)),
    deleteMonthFocus: (id) => andRefreshLists(() => remote.deleteMonthFocus(id)),
  }
  return api
}
