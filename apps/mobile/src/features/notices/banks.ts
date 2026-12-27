/** Aplicativos que mandam aviso de compra. A lista é a mesma do manifesto de modules/phone. */
import type { Account } from '@financas/app-data/ledger/domain/types.ts'

export const BANK_APPS = [
  { id: 'br.com.intermedium', name: 'Inter' },
  { id: 'com.itau', name: 'Itaú' },
  { id: 'com.nu.production', name: 'Nubank' },
  { id: 'com.picpay', name: 'PicPay' },
  { id: 'com.mercadopago.wallet', name: 'Mercado Pago' },
  { id: 'com.bradesco', name: 'Bradesco' },
  { id: 'br.com.bb.android', name: 'Banco do Brasil' },
  { id: 'br.com.gabba.Caixa', name: 'Caixa' },
  { id: 'com.santander.app', name: 'Santander' },
  { id: 'com.c6bank.app', name: 'C6' },
  { id: 'br.com.neon', name: 'Neon' },
  { id: 'br.com.uol.ps.myaccount', name: 'PagBank' },
  { id: 'com.google.android.apps.walletnfcrel', name: 'Carteira do Google' },
  { id: 'com.samsung.android.spay', name: 'Samsung Wallet' },
] as const

const WALLETS: readonly string[] = [
  'com.google.android.apps.walletnfcrel',
  'com.samsung.android.spay',
]
/** A carteira do celular avisa a compra que o banco também avisa. */
export const isWallet = (app: string): boolean => WALLETS.includes(app)

const plain = (text: string) =>
  text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()

/** A conta traz o nome de outro banco da lista. Na carteira cabe cartão de qualquer um. */
export const isOtherBanks = (app: string, account: Account): boolean =>
  !isWallet(app) &&
  !BANK_APPS.some((b) => b.id === app && plain(account.name).includes(plain(b.name))) &&
  BANK_APPS.some((b) => b.id !== app && plain(account.name).includes(plain(b.name)))

/**
 * A conta que combina com o aviso: a que leva o nome do banco, cartão quando é
 * crédito. Sem uma só que sirva, '' (o formulário sugere a de sempre).
 */
export function accountOfNotice(
  { app, credit }: { app: string; credit: boolean },
  accounts: readonly Account[],
): string {
  const bank = BANK_APPS.find((b) => b.id === app)
  const active = accounts.filter((a) => a.archivedAt === null && (a.card !== null) === credit)
  const named =
    bank === undefined ? active : active.filter((a) => plain(a.name).includes(plain(bank.name)))
  // Cartão com apelido: se só há um, é nele, a não ser que traga o nome de outro banco.
  // No débito, sem o nome, não dá para saber.
  const nicknamed = active.filter(
    (a) => !BANK_APPS.some((b) => plain(a.name).includes(plain(b.name))),
  )
  const [found, other] = named.length === 0 && credit ? nicknamed : named
  return found !== undefined && other === undefined ? found.id : ''
}
