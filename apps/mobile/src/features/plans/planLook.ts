import type { PlanKind } from '@financas/core'
import type { LucideIcon } from 'lucide-react-native'

import { chart } from '../../theme/tokens.ts'
import { Bike, GraduationCap, House, ShoppingBag, Smartphone, Sofa } from '../../ui/icons.ts'
import type { StrokeName } from '../../ui/StrokeArt.tsx'
import { artOf, tileOf } from './wishArt.ts'

const ART_BY_KIND: Partial<Record<PlanKind, StrokeName>> = {
  car: 'car',
  motorcycle: 'motorcycle',
  trip: 'trip',
}

/** O desenho do plano: pelo nome e, sem palavra conhecida, pelo tipo. */
export function planArt(title: string, kind: PlanKind): StrokeName {
  const byName = artOf(title)
  return byName === 'bag' ? (ART_BY_KIND[kind] ?? 'bag') : byName
}

const TILES: Partial<Record<PlanKind, { icon: LucideIcon; tint: string }>> = {
  motorcycle: { icon: Bike, tint: chart[1] },
  electronics: { icon: Smartphone, tint: chart[5] },
  home_item: { icon: Sofa, tint: chart[6] },
  course: { icon: GraduationCap, tint: chart[7] },
  property: { icon: House, tint: chart[3] },
  generic: { icon: ShoppingBag, tint: chart[4] },
}

export function planTile(title: string, kind: PlanKind): { icon: LucideIcon; tint: string } {
  return artOf(title) === 'bag' ? (TILES[kind] ?? tileOf(title)) : tileOf(title)
}
