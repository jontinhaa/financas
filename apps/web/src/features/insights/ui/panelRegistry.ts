/**
 * Um componente por id do catálogo (ADR 0036). O teste de contrato confere
 * que toda entrada pronta dos painéis tem componente e que todo componente
 * daqui tem entrada no catálogo.
 */
import { monthOf, shiftMonth } from '@financas/core'

import {
  Credito,
  MediasMensais,
  ParcelasComprometidas,
  SalarioDura,
  SaldoBancos,
  SeTivesseGuardado,
} from './cards/balanceCards.tsx'
import { mediasContext, monthContext } from './cards/cardText.ts'
import {
  CompraMaisCara,
  Conquistas,
  MaiorPagamento,
  MesesMaisPesados,
  MesmoMesAnoPassado,
  PrimeiraEUltima,
  Recordes,
} from './cards/historyCards.tsx'
import {
  ComparacaoMesPassado,
  FixosXVariaveis,
  Gastinhos,
  PizzaDoMes,
  ProjecaoDoMes,
  QuantoPassou,
  RankingCategorias,
} from './cards/monthCards.tsx'
import {
  AssinaturasMudaram,
  CalendarioDeCalor,
  DiaDaSemana,
  FimDeSemana,
  JurosETarifas,
  Lugares,
  SequenciaSemGastar,
} from './cards/patternCards.tsx'
import type { PanelDefinition } from './panelTypes.ts'
import { capitalize, formatMonthName } from './panelView.ts'

const fixed = (text: string) => () => text

export const PANEL_COMPONENTS: Readonly<Record<string, PanelDefinition>> = {
  'pizza-do-mes': { Component: PizzaDoMes, wide: true },
  'ranking-categorias': { Component: RankingCategorias, wide: true },
  'quanto-passou': { Component: QuantoPassou },
  'projecao-do-mes': { Component: ProjecaoDoMes, context: monthContext },
  'fixos-x-variaveis': { Component: FixosXVariaveis },
  gastinhos: { Component: Gastinhos },
  'comparacao-mes-passado': { Component: ComparacaoMesPassado, context: monthContext, wide: true },
  'saldo-bancos': { Component: SaldoBancos, context: fixed('Hoje') },
  credito: { Component: Credito, context: fixed('Faturas abertas') },
  'medias-mensais': { Component: MediasMensais, context: mediasContext, wide: true },
  'parcelas-comprometidas': {
    Component: ParcelasComprometidas,
    context: fixed('Próximas faturas'),
  },
  'salario-dura': { Component: SalarioDura, context: fixed('Desde o último salário') },
  'se-tivesse-guardado': { Component: SeTivesseGuardado },
  'dia-da-semana': { Component: DiaDaSemana },
  'fim-de-semana': { Component: FimDeSemana },
  lugares: { Component: Lugares },
  'juros-e-tarifas': { Component: JurosETarifas },
  'calendario-de-calor': { Component: CalendarioDeCalor, wide: true },
  'assinaturas-mudaram': { Component: AssinaturasMudaram, context: fixed('Contas que voltam') },
  'sequencia-sem-gastar': { Component: SequenciaSemGastar, context: fixed('Até hoje') },
  'compra-mais-cara': { Component: CompraMaisCara },
  'maior-pagamento': { Component: MaiorPagamento },
  'meses-mais-pesados': { Component: MesesMaisPesados },
  'mesmo-mes-ano-passado': {
    Component: MesmoMesAnoPassado,
    context: (ctx) => {
      const month = monthOf(ctx.input.today)
      return `${capitalize(formatMonthName(month))}: ${month.slice(0, 4)} x ${shiftMonth(month, -12).slice(0, 4)}`
    },
    wide: true,
  },
  recordes: { Component: Recordes, context: fixed('Todo o histórico') },
  'primeira-e-ultima': { Component: PrimeiraEUltima, context: fixed('Todo o histórico') },
  conquistas: { Component: Conquistas, context: fixed('Todo o histórico'), wide: true },
}
