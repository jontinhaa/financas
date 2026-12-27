/**
 * O que se lê com calma, a um toque dos painéis. Contas a pagar, Orçamento e Te devem não
 * entram: o lugar deles é o Início (ADR 0056).
 */
import { closedMonthOf } from '@financas/app-data/closing/session/closingData.ts'
import { monthName, type LocalDate } from '@financas/core'
import { useRouter, type Href } from 'expo-router'
import type { LucideIcon } from 'lucide-react-native'

import { chart } from '../../theme/tokens.ts'
import { Group, Row, Section, Tile } from '../../ui/blocks.tsx'
import { ChartPie, Flag, TrendingDown } from '../../ui/icons.ts'

const LINKS: readonly {
  href: Href
  icon: LucideIcon
  tint: string
  title: string
  detail: (today: LocalDate) => string
}[] = [
  {
    href: '/semana',
    icon: ChartPie,
    tint: chart[7],
    title: 'Sua semana',
    detail: () => 'Quanto foi, contra uma semana normal',
  },
  {
    href: '/fechamento',
    icon: Flag,
    tint: chart[5],
    title: 'Fechamento',
    detail: (today) => `Como ${monthName(closedMonthOf(null, today))} foi, e o que mudar`,
  },
  {
    href: '/dividas',
    icon: TrendingDown,
    tint: chart[4],
    title: 'Sair das dívidas',
    detail: () => 'Qual pagar primeiro e quando acaba',
  },
]

export function ReviewLinks({ today }: { today: LocalDate }) {
  const router = useRouter()
  return (
    <Section title="Rever o mês">
      <Group>
        {LINKS.map((link) => (
          <Row
            key={link.title}
            leading={<Tile icon={link.icon} tint={link.tint} />}
            title={link.title}
            detail={link.detail(today)}
            chevron
            onPress={() => {
              router.push(link.href)
            }}
          />
        ))}
      </Group>
    </Section>
  )
}
