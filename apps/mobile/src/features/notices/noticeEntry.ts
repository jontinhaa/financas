/** Do aviso do banco para o lançamento: o que o app já sabe do lugar vem preenchido. */
import type { EntryDraft } from '@financas/app-data/entry/entryDraft.ts'
import type { Account, Category } from '@financas/app-data/ledger/domain/types.ts'
import { guessCategory, knownPlace } from '@financas/core'

import type { EntryHistory } from '../entry/useEntryHistory.ts'
import { accountOfNotice, isOtherBanks } from './banks.ts'
import type { InboxItem } from './inbox.ts'
import { niceName } from './niceName.ts'

/** O que a pessoa trocou no cartão; sem a chave, vale a sugestão. */
export interface NoticeChoice {
  categoryId?: string | null
  accountId?: string
}

export interface NoticeEntry {
  draft: EntryDraft
  /** Tem nome, conta e categoria: dá para lançar sem abrir a tela. */
  ready: boolean
}

/** "Pix enviado", "Compra no crédito": dinheiro para uma pessoa não é compra. */
export function noticeKind({ kind, credit, pix }: InboxItem): string {
  if (pix === true) return kind === 'income' ? 'Pix recebido' : 'Pix enviado'
  if (kind === 'income') return 'Entrada'
  return credit ? 'Compra no crédito' : 'Gasto'
}

export function noticeEntry(
  item: InboxItem,
  choice: NoticeChoice,
  data: EntryHistory & { accounts: readonly Account[]; categories: readonly Category[] },
): NoticeEntry {
  const place = knownPlace(item.who, item.kind, data.rows)
  const usual = data.accounts.find((a) => a.id === place?.accountId)
  // A conta de sempre só serve se for do tipo que o aviso diz (crédito no cartão, o resto
  // fora) e se não for de outro banco: o do Nubank não saiu da conta do Inter.
  const fits =
    usual?.archivedAt === null &&
    (usual.card !== null) === item.credit &&
    !isOtherBanks(item.app, usual)
  const accountId =
    choice.accountId ?? (accountOfNotice(item, data.accounts) || (fits ? usual.id : ''))
  const categoryId =
    choice.categoryId === undefined ? guessCategory(item.who, item.kind, data) : choice.categoryId
  const card = data.accounts.find((a) => a.id === accountId)?.card ?? null
  const description = niceName(item.who)
  return {
    draft: {
      kind: item.kind,
      cents: item.cents,
      description,
      occurredOn: item.on,
      accountId,
      toAccountId: null,
      categoryId,
      installments: item.kind === 'expense' ? (item.installments ?? 1) : 1,
      tagIds: [],
    },
    ready:
      description !== '' &&
      accountId !== '' &&
      categoryId !== null &&
      // Parcelado fora do cartão não tem onde cair: quem resolve é a pessoa, na tela.
      (item.installments === undefined || card !== null),
  }
}
