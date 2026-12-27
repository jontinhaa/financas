/** Tudo de cuidar do dinheiro a um toque do Início. */
import { useRouter, type Href } from 'expo-router'
import type { LucideIcon } from 'lucide-react-native'
import { StyleSheet, useWindowDimensions, View } from 'react-native'

import { chart } from '../../theme/tokens.ts'
import { Chip, ChipRow } from '../../ui/Chip.tsx'
import { Calendar, ChartPie, Flag, HandCoins, Landmark, Target } from '../../ui/icons.ts'

/**
 * Contas a pagar, Orçamento e Te devem só têm este caminho fixo (ADR 0056). Vêm primeiro
 * para os três aparecerem sem empurrar a fileira. As cores são as mesmas da lista "Rever o
 * mês", nos Painéis.
 */
const PLACES: readonly { href: Href; icon: LucideIcon; tint: string; title: string }[] = [
  { href: '/contas-a-pagar', icon: Calendar, tint: chart[3], title: 'A pagar' },
  { href: '/orcamento', icon: Target, tint: chart[1], title: 'Orçamento' },
  { href: '/te-devem', icon: HandCoins, tint: chart[2], title: 'Te devem' },
  { href: '/contas', icon: Landmark, tint: chart[0], title: 'Contas' },
  { href: '/semana', icon: ChartPie, tint: chart[7], title: 'Sua semana' },
  { href: '/fechamento', icon: Flag, tint: chart[5], title: 'Fechamento' },
]

/** Os três primeiros, com as margens, ocupam 398 dp. Abaixo disto levam menos folga e cabem em 358. */
const ROOMY_WIDTH = 400

export function Shortcuts() {
  const router = useRouter()
  const tight = useWindowDimensions().width < ROOMY_WIDTH
  return (
    <View style={styles.row}>
      <ChipRow tight={tight}>
        {PLACES.map((place) => (
          <Chip
            key={place.title}
            title={place.title}
            icon={place.icon}
            tint={place.tint}
            tight={tight}
            onPress={() => {
              router.push(place.href)
            }}
          />
        ))}
      </ChipRow>
    </View>
  )
}

const styles = StyleSheet.create({ row: { marginTop: 24 } })
