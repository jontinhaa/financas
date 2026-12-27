/**
 * Formas de pagar (ADR 0042): à vista, cartão, financiado e consórcio, com o
 * custo a mais e o primeiro mês em que cada uma cabe sem aperto. O app compara;
 * não indica banco, administradora nem linha de crédito.
 */
import { assertCents, type Cents } from '../../money.ts'
import type { CostSource, PaymentOffer, PlanKind } from './types.ts'

const FINANCING_SOURCE: CostSource = {
  name: 'SimulAuto, com as taxas por instituição do Banco Central',
  url: 'https://simulauto.com.br/dados/taxas-financiamento-veiculos-por-banco',
  asOf: '2026-09',
}
const CONSORTIUM_SOURCE: CostSource = {
  name: 'Banco Central, Panorama de Consórcios 2024',
  url: 'https://www.bcb.gov.br/content/estabilidadefinanceira/panoramaconsorcio/panorama_de_consorcios_2024.pdf',
  asOf: '2024',
}

/** Médias públicas, só para comparar enquanto a pessoa não tem uma proposta. */
export const PAYMENT_DEFAULTS = {
  financing: { downPaymentPercent: 20, monthlyRateBp: 176, months: 48, source: FINANCING_SOURCE },
  consortium: {
    car: { feeBp: 1501, months: 90 },
    motorcycle: { feeBp: 2127, months: 66 },
    source: CONSORTIUM_SOURCE,
  },
  cardInstallments: 10,
} as const

/** Parcela fixa (tabela Price), arredondada para cima no centavo. */
export function fixedInstallment(
  financedCents: Cents,
  monthlyRateBp: number,
  months: number,
): Cents {
  assertCents(financedCents, 'valor financiado')
  if (!Number.isSafeInteger(months) || months < 1) {
    throw new RangeError(`número de parcelas inválido: ${String(months)}`)
  }
  if (financedCents <= 0) return 0
  if (monthlyRateBp <= 0) return Math.ceil(financedCents / months)
  // A taxa é taxa, não dinheiro: a parcela volta a centavos inteiros.
  const rate = monthlyRateBp / 10000
  return Math.ceil((financedCents * rate) / (1 - (1 + rate) ** -months))
}

export interface OfferWithBasis {
  offer: PaymentOffer
  basis: 'user' | 'assumption'
  source: CostSource | null
}

/** As propostas da pessoa; sem nenhuma, as médias públicas do tipo de compra. */
export function offersFor(
  kind: PlanKind,
  priceCents: Cents,
  offers: readonly PaymentOffer[],
  hasCard: boolean,
): OfferWithBasis[] {
  if (offers.length > 0) return offers.map((offer) => ({ offer, basis: 'user', source: null }))
  if (kind === 'car' || kind === 'motorcycle') {
    const { financing, consortium } = PAYMENT_DEFAULTS
    return [
      {
        offer: {
          mode: 'financing',
          downPaymentCents: Math.round((priceCents * financing.downPaymentPercent) / 100),
          monthlyRateBp: financing.monthlyRateBp,
          months: financing.months,
        },
        basis: 'assumption',
        source: financing.source,
      },
      {
        offer: { mode: 'consortium', ...consortium[kind] },
        basis: 'assumption',
        source: consortium.source,
      },
    ]
  }
  if (!hasCard || kind === 'property') return []
  return [
    {
      offer: {
        mode: 'card',
        installments: PAYMENT_DEFAULTS.cardInstallments,
        totalCents: priceCents,
      },
      basis: 'assumption',
      source: null,
    },
  ]
}
