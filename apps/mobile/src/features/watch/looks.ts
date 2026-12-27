import type { MonitorKey } from '@financas/core'
import type { LucideIcon } from 'lucide-react-native'

import { chart, color } from '../../theme/tokens.ts'
import {
  CalendarClock,
  Copy,
  Crosshair,
  Flag,
  Percent,
  Repeat,
  ShoppingBag,
  Target,
  TrendingUp,
  TriangleAlert,
} from '../../ui/icons.ts'

interface WatchLook {
  icon: LucideIcon
  tint: string
  /** O assunto: o mesmo personagem cuida de mais de um, e o nome sozinho não diz qual. */
  title: string
  /** Continua a frase depois do nome: "Coruja: mesmo valor e…". */
  watches: string
}

/** O assunto de cada vigia; quem dá o nome é o personagem (ADR 0009). */
export const WATCH_LOOKS: Record<MonitorKey, WatchLook> = {
  duplicate_charge: {
    icon: Copy,
    tint: chart[0],
    title: 'Cobrança repetida',
    watches: 'mesmo valor e mesma descrição em poucos dias',
  },
  unusual_spend: {
    icon: TriangleAlert,
    tint: chart[3],
    title: 'Gasto fora do normal',
    watches: 'bem acima do seu costume numa categoria',
  },
  budget_threshold: {
    icon: Target,
    tint: chart[1],
    title: 'Teto do orçamento',
    watches: 'quando chega a 80% e quando passa',
  },
  trends: {
    icon: TrendingUp,
    tint: chart[5],
    title: 'O que acelerou no mês',
    watches: 'no dia 16, as categorias que subiram na primeira quinzena',
  },
  monthly_close: {
    icon: Flag,
    tint: chart[7],
    title: 'Fechamento do mês',
    watches: 'no começo do mês, como foi o anterior',
  },
  wish_check: {
    icon: ShoppingBag,
    tint: chart[4],
    title: 'Compra que você adiou',
    watches: 'depois de 7 dias, pergunta se você ainda quer',
  },
  recurring_change: {
    icon: Repeat,
    tint: chart[2],
    title: 'Conta que mudou',
    watches: 'aumento de preço e assinatura nova',
  },
  annual_bill: {
    icon: CalendarClock,
    tint: chart[6],
    title: 'Conta do ano',
    watches: '30 dias antes, com o valor do ano passado',
  },
  fee_spotted: {
    icon: Percent,
    tint: color.warning,
    title: 'Juros e tarifas',
    watches: 'multa e anuidade também, assim que aparecem',
  },
  month_focus: {
    icon: Crosshair,
    tint: chart[1],
    title: 'Foco do mês',
    watches: 'quando chega no limite combinado e se passar',
  },
}
