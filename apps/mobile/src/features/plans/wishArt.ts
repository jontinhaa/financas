import type { LucideIcon } from 'lucide-react-native'
import Bike from 'lucide-react-native/icons/bike'
import Car from 'lucide-react-native/icons/car'
import Laptop from 'lucide-react-native/icons/laptop'
import ShoppingBag from 'lucide-react-native/icons/shopping-bag'
import TreePalm from 'lucide-react-native/icons/tree-palm'

import { chart } from '../../theme/tokens.ts'
import type { StrokeName } from '../../ui/StrokeArt.tsx'

const ARTS: readonly [RegExp, StrokeName][] = [
  [/carro|onix|gol|hb20|kwid|corolla|civic/i, 'car'],
  [/moto|motocicleta|scooter|biz|bros/i, 'motorcycle'],
  [/notebook|laptop|computador|macbook|pc|monitor/i, 'laptop'],
  [/viage[mn]|férias|ferias|praia|passagem|hotel|pousada|cruzeiro|intercâmbio/i, 'trip'],
]

/** O desenho que combina com o nome do desejo. Sem palavra conhecida, a sacola. */
export function artOf(title: string): StrokeName {
  const words = title.split(/[^\p{L}\p{N}]+/u)
  for (const [pattern, art] of ARTS) {
    if (words.some((word) => new RegExp(`^(?:${pattern.source})s?$`, 'i').test(word))) return art
  }
  return 'bag'
}

const TILES: Partial<Record<StrokeName, { icon: LucideIcon; tint: string }>> = {
  car: { icon: Car, tint: chart[0] },
  motorcycle: { icon: Bike, tint: chart[1] },
  laptop: { icon: Laptop, tint: chart[5] },
  trip: { icon: TreePalm, tint: chart[2] },
}

/** O mesmo assunto em tamanho de ícone, para a lista. */
export const tileOf = (title: string) =>
  TILES[artOf(title)] ?? { icon: ShoppingBag, tint: chart[4] }
