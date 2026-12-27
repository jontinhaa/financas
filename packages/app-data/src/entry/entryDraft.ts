/**
 * O rascunho de um lançamento: o que a pessoa escolheu na tela, antes de
 * gravar. Um só para gasto, receita, transferência e compra parcelada; as
 * regras de validação são as mesmas do site (schemas.ts).
 */
import {
  DESCRIPTION_MAX_LENGTH,
  installmentSchedule,
  isLocalDate,
  kindOfAmount,
  MAX_AMOUNT_CENTS,
  MIN_TRANSACTION_DATE,
  signedAmount,
  type Cents,
  type LocalDate,
  type TransactionKind,
} from '@financas/core'

import type { LedgerGateway } from '../ledger/data/ledgerGateway.ts'
import { fail, ok, type LedgerErrorCode, type LedgerResult } from '../ledger/domain/errors.ts'
import { followUpOfEdit } from '../ledger/domain/reviewOnEdit.ts'
import type { Account, Transaction, TransactionInput } from '../ledger/domain/types.ts'

export type EntryKind = TransactionKind | 'transfer'

export interface EntryDraft {
  kind: EntryKind
  /** Sempre positivo: o sinal vem do tipo. */
  cents: Cents
  description: string
  occurredOn: LocalDate
  accountId: string
  /** Só transferência: para onde vai. */
  toAccountId: string | null
  categoryId: string | null
  /** 1 = à vista. */
  installments: number
  tagIds: readonly string[]
}

export type DraftField = 'cents' | 'account' | 'toAccount' | 'date' | 'installments'

/** O que falta para poder gravar, já em pt-BR; null = pronto. */
export function draftIssue(
  draft: EntryDraft,
  accounts: readonly Account[],
): { field: DraftField; message: string } | null {
  if (draft.cents <= 0) return { field: 'cents', message: 'Digite o valor.' }
  if (draft.cents > MAX_AMOUNT_CENTS) {
    return { field: 'cents', message: 'Valor acima de R$ 1 bilhão. Confira os dígitos.' }
  }
  if (!isLocalDate(draft.occurredOn) || draft.occurredOn < MIN_TRANSACTION_DATE) {
    return { field: 'date', message: 'Escolha uma data válida.' }
  }
  if (!accounts.some((a) => a.id === draft.accountId)) {
    return { field: 'account', message: 'Escolha a conta.' }
  }
  if (draft.kind === 'transfer') {
    if (draft.toAccountId === null || !accounts.some((a) => a.id === draft.toAccountId)) {
      return { field: 'toAccount', message: 'Escolha para onde vai o dinheiro.' }
    }
    if (draft.toAccountId === draft.accountId) {
      return { field: 'toAccount', message: 'Escolha duas contas diferentes.' }
    }
  } else if (draft.installments > 1 && draft.cents < draft.installments) {
    return { field: 'installments', message: 'Cada parcela precisa de pelo menos R$ 0,01.' }
  }
  return null
}

/** Descrição vazia não trava: usa a categoria ou o tipo. */
export function draftDescription(draft: EntryDraft, categoryName: string | null): string {
  const typed = draft.description.trim().slice(0, DESCRIPTION_MAX_LENGTH)
  if (typed !== '') return typed
  if (draft.kind === 'transfer') return 'Transferência'
  return categoryName ?? (draft.kind === 'expense' ? 'Gasto' : 'Receita')
}

export function draftOf(t: Transaction): EntryDraft {
  return {
    kind: kindOfAmount(t.amountCents),
    cents: Math.abs(t.amountCents),
    description: t.description,
    occurredOn: t.occurredOn,
    accountId: t.accountId,
    toAccountId: null,
    categoryId: t.categoryId,
    installments: 1,
    tagIds: t.tagIds,
  }
}

function inputOf(draft: EntryDraft, description: string): TransactionInput {
  return {
    accountId: draft.accountId,
    categoryId: draft.categoryId,
    amountCents: signedAmount(draft.kind === 'income' ? 'income' : 'expense', draft.cents),
    occurredOn: draft.occurredOn,
    description,
  }
}

export interface SavedEntry {
  /** Lançamento comum: o id para o "Desfazer". Null nas outras formas. */
  id: string | null
  /** As tags não entraram; o lançamento sim. */
  withoutTags: boolean
}

/**
 * Grava um lançamento novo. `key` é escolhida quando o formulário abre: tocar
 * duas vezes, ou tentar de novo depois de uma falha, nunca cria dois (ADR 0043).
 */
export async function saveNewEntry(
  gateway: LedgerGateway,
  {
    draft,
    description,
    key,
    accounts,
  }: { draft: EntryDraft; description: string; key: string; accounts: readonly Account[] },
): Promise<LedgerResult<SavedEntry>> {
  if (draftIssue(draft, accounts) !== null) return fail('invalid_input')
  if (draft.kind === 'transfer') {
    const moved = await gateway.createTransfer(
      {
        fromAccountId: draft.accountId,
        toAccountId: draft.toAccountId ?? '',
        amountCents: draft.cents,
        occurredOn: draft.occurredOn,
        description,
      },
      key,
    )
    return moved.ok ? ok({ id: null, withoutTags: false }) : moved
  }
  const input = inputOf(draft, description)
  if (draft.installments > 1) {
    const card = accounts.find((a) => a.id === draft.accountId)?.card ?? null
    if (card === null || draft.kind !== 'expense') return fail('invalid_input')
    const parcels = installmentSchedule({
      purchasedOn: input.occurredOn,
      totalCents: input.amountCents,
      count: draft.installments,
      cycle: card,
    })
    const created = await gateway.createInstallmentPurchase(
      {
        accountId: input.accountId,
        categoryId: input.categoryId,
        description,
        parcels: parcels.map((p) => ({ occurredOn: p.occurredOn, amountCents: p.amountCents })),
      },
      key,
    )
    if (!created.ok) return created
    return ok({ id: null, withoutTags: !(await tagInstallments(gateway, draft, created.value)) })
  }
  const created = await gateway.createTransaction(input, key)
  if (!created.ok) return created
  // O lançamento já existe: tag que falha não pode virar "tente de novo".
  const tagged =
    draft.tagIds.length === 0 ||
    (await gateway.setTransactionTags(created.value.id, draft.tagIds)).ok
  return ok({ id: created.value.id, withoutTags: !tagged })
}

async function tagInstallments(
  gateway: LedgerGateway,
  draft: EntryDraft,
  groupId: string,
): Promise<boolean> {
  if (draft.tagIds.length === 0) return true
  const listed = await gateway.listAccountTransactions([draft.accountId])
  if (!listed.ok) return false
  for (const parcel of listed.value.filter((t) => t.installment?.groupId === groupId)) {
    if (!(await gateway.setTransactionTags(parcel.id, draft.tagIds)).ok) return false
  }
  return true
}

/** Salva a edição; importado também é revisado ou ensina a regra (ADR 0014). */
export async function saveEditedEntry(
  gateway: LedgerGateway,
  before: Transaction,
  draft: EntryDraft,
  description: string,
): Promise<LedgerResult<void>> {
  const input = inputOf(draft, description)
  const saved = await gateway.updateTransaction(before.id, input)
  if (!saved.ok) return saved
  const same =
    draft.tagIds.length === before.tagIds.length &&
    draft.tagIds.every((id) => before.tagIds.includes(id))
  if (!same) {
    const tagged = await gateway.setTransactionTags(before.id, draft.tagIds)
    if (!tagged.ok) return tagged
  }
  // Se isto falhar, a edição já valeu: só não aprende desta vez.
  const followUp = followUpOfEdit(before, input)
  if (followUp.kind === 'confirm') await gateway.confirmReview([followUp.confirmation])
  if (followUp.kind === 'learn') await gateway.learnRules([followUp.lesson])
  return ok(undefined)
}

export type EntryError = LedgerErrorCode
