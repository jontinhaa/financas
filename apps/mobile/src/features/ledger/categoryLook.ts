import type { Category } from '@financas/app-data/ledger/domain/types.ts'
import type { LucideIcon } from 'lucide-react-native'

import { chart, color } from '../../theme/tokens.ts'
import {
  Banknote,
  Bus,
  Clapperboard,
  HeartPulse,
  KeyRound,
  Repeat,
  ShoppingCart,
  Tag,
  Utensils,
  Wrench,
} from '../../ui/icons.ts'

export interface Look {
  icon: LucideIcon
  tint: string
}

/** Assunto pelo nome da categoria. O número é a cor do gráfico (ADR 0036). */
const SUBJECTS: readonly [RegExp, LucideIcon, number][] = [
  [/moradia|aluguel|condominio|luz|agua|internet/, KeyRound, 0],
  [/comer|comida|alimenta|restaurante|lanche|ifood|delivery/, Utensils, 1],
  [/mercado|feira|supermercado/, ShoppingCart, 2],
  [/transporte|gasolina|combustivel|uber|onibus|moto|carro/, Bus, 3],
  [/lazer|cinema|viagem|passeio|jogo/, Clapperboard, 4],
  [/assinatura|streaming/, Repeat, 5],
  [/casa|reforma|manutencao/, Wrench, 6],
  [/saude|farmacia|academia|medic/, HeartPulse, 7],
]

const plain = (text: string) =>
  text.toLocaleLowerCase('pt-BR').normalize('NFD').replace(/\p{M}/gu, '')

/** Mesma categoria, mesma cara em toda tela. Nome desconhecido ganha uma cor estável. */
export function lookOf(category: Pick<Category, 'name' | 'kind'> | null): Look {
  if (category === null) return { icon: Tag, tint: color.sub }
  if (category.kind === 'income') return { icon: Banknote, tint: color.income }
  const name = plain(category.name)
  for (const [pattern, icon, index] of SUBJECTS) {
    if (pattern.test(name)) return { icon, tint: chart[index] ?? color.sub }
  }
  let hash = 0
  for (const char of name) hash = (hash * 31 + (char.codePointAt(0) ?? 0)) >>> 0
  return { icon: Tag, tint: chart[hash % chart.length] ?? color.sub }
}
