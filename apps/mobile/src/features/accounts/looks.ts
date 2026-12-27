import type { Account } from '@financas/app-data/ledger/domain/types.ts'
import type { LucideIcon } from 'lucide-react-native'

import { chart, color } from '../../theme/tokens.ts'
import { CreditCard, Landmark, PiggyBank, Smartphone, Wallet } from '../../ui/icons.ts'

/** A cara de cada tipo de conta, igual em toda tela. */
export const ACCOUNT_LOOKS: Record<
  Account['kind'],
  { icon: LucideIcon; tint: string; name: string }
> = {
  checking: { icon: Landmark, tint: chart[0], name: 'Conta corrente' },
  savings: { icon: PiggyBank, tint: chart[2], name: 'Poupança' },
  cash: { icon: Wallet, tint: chart[3], name: 'Dinheiro' },
  wallet: { icon: Smartphone, tint: chart[5], name: 'Carteira digital' },
  credit_card: { icon: CreditCard, tint: color.sub, name: 'Cartão' },
}
