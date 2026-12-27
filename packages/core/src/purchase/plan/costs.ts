/**
 * Quanto custa de verdade (ADR 0042): o preço, o que se paga junto e o que
 * passa a sair da conta depois. Cada tipo de compra tem o seu modelo.
 *
 * Regras:
 * - Preço nunca é inventado: sem preço, não há custo.
 * - Todo número que não veio da pessoa sai como `assumption`, com a frase de
 *   como foi feito e, quando existe, a fonte com a data.
 * - Custo conhecido sem número confiável não vira chute: vai em `notIncluded`.
 */
import { sumCents, type Cents } from '../../money.ts'
import type { LocalDate } from '../../time.ts'
import type {
  CostLine,
  CostLineId,
  CostSource,
  PlanCost,
  PlanDetails,
  PlanInput,
  PlanKind,
} from './types.ts'

/** IPVA por estado, em pontos-base do valor. Estado fora da tabela usa o padrão. */
export const VEHICLE_TAX: Record<
  string,
  { carBp: number; motorcycleBp: number; exemptAfterYears: number; licensingCents: Cents }
> = {
  PA: { carBp: 250, motorcycleBp: 100, exemptAfterYears: 15, licensingCents: 28808 },
}
const DEFAULT_TAX = {
  carBp: 400,
  motorcycleBp: 200,
  exemptAfterYears: 20,
  licensingCents: 20000,
}

const PA_TAX_SOURCE: CostSource = {
  name: 'AutoPapo, com dados da Sefa do Pará',
  url: 'https://autopapo.com.br/noticia/ipva-pa-2025-sefa-datas-valores-descontos/',
  asOf: '2026-01',
}
const PA_LICENSING_SOURCE: CostSource = {
  name: 'Garagem360',
  url: 'https://garagem360.com.br/licenciamento-2026-veja-taxas-de-todos-os-estados-e-prazos-para-pagar/',
  asOf: '2026',
}
const OWNERSHIP_STUDY: CostSource = {
  name: 'ValorFinal, estudo de custo do carro',
  url: 'https://valorfinal.com.br/estudos/custo-real-de-ter-um-carro',
  asOf: '2026',
}

export const VEHICLE_DEFAULTS = {
  car: {
    kmPerMonth: 800,
    kmPerLiterTenths: 110,
    insuranceBp: 400,
    maintenanceBp: 350,
    maintenanceMinCents: 15000,
  },
  motorcycle: {
    kmPerMonth: 800,
    kmPerLiterTenths: 350,
    insuranceBp: 500,
    maintenanceBp: 500,
    maintenanceMinCents: 6000,
  },
  fuelPricePerLiterCents: 600,
  depreciationBp: 1000,
} as const

/** Quanto o preço costuma subir por ano enquanto a pessoa junta. Suposição, editável. */
export const PRICE_GROWTH_BP: Record<PlanKind, number> = {
  car: 400,
  motorcycle: 400,
  trip: 600,
  electronics: 0,
  home_item: 400,
  course: 500,
  property: 600,
  generic: 400,
}

/** Folga para imprevisto na viagem. */
const TRIP_BUFFER_BP = 1000

const NOT_INCLUDED: Partial<Record<PlanKind, string[]>> = {
  car: ['Transferência e vistoria no Detran', 'Estacionamento, lavagem e multas'],
  motorcycle: ['Transferência e vistoria no Detran', 'Capacete e equipamento'],
  electronics: ['Capa, película e garantia estendida'],
  home_item: ['Frete e instalação'],
  course: ['Material e transporte'],
  property: ['ITBI, escritura e registro', 'Mudança e reforma'],
}

const bpOf = (cents: Cents, bp: number): Cents => Math.round((cents * bp) / 10000)

export function growthBpOf(kind: PlanKind, details: PlanDetails): number {
  if (details.priceGrowthYearlyBp !== undefined) return details.priceGrowthYearlyBp
  // O usado de um ano certo não sobe: envelhece enquanto a pessoa junta.
  if ((kind === 'car' || kind === 'motorcycle') && details.condition === 'used') return 0
  return PRICE_GROWTH_BP[kind]
}

/** O preço daqui a `months` meses, com a alta do ano espalhada. */
export function priceAfter(priceCents: Cents, yearlyBp: number, months: number): Cents {
  if (yearlyBp === 0 || months <= 0) return priceCents
  // A taxa é taxa, não dinheiro: o resultado volta a centavos inteiros.
  return Math.round(priceCents * (1 + yearlyBp / 10000) ** (months / 12))
}

interface LineDraft {
  label: string
  when: CostLine['when']
  cents: Cents
  cash?: boolean
  note: string
  source?: CostSource
}

function vehicleLines(
  kind: 'car' | 'motorcycle',
  priceCents: Cents,
  details: PlanDetails,
  state: string,
  today: LocalDate,
): Partial<Record<CostLineId, LineDraft>> {
  const base = VEHICLE_DEFAULTS[kind]
  const known = VEHICLE_TAX[state]
  const tax = known ?? DEFAULT_TAX
  const taxBp = kind === 'car' ? tax.carBp : tax.motorcycleBp
  const age = details.modelYear === undefined ? 0 : Number(today.slice(0, 4)) - details.modelYear
  const exempt = age > tax.exemptAfterYears
  const km = details.kmPerMonth ?? base.kmPerMonth
  const perLiter = Math.max(details.kmPerLiterTenths ?? base.kmPerLiterTenths, 1)
  const fuelPrice = details.fuelPricePerLiterCents ?? VEHICLE_DEFAULTS.fuelPricePerLiterCents
  const percent = (bp: number) => `${String(bp / 100).replace('.', ',')}%`
  const maintenance = Math.max(
    Math.round(bpOf(priceCents, base.maintenanceBp) / 12),
    base.maintenanceMinCents,
  )
  return {
    vehicle_tax: {
      label: 'IPVA',
      when: 'monthly',
      cents: exempt ? 0 : Math.round(bpOf(priceCents, taxBp) / 12),
      note: exempt
        ? `Isento: mais de ${String(tax.exemptAfterYears)} anos de fabricação.`
        : known === undefined
          ? `${percent(taxBp)} do valor por ano, dividido por 12. A alíquota muda por estado.`
          : `${percent(taxBp)} do valor por ano no ${state}, dividido por 12.`,
      ...(known === undefined ? {} : { source: PA_TAX_SOURCE }),
    },
    licensing: {
      label: 'Licenciamento',
      when: 'monthly',
      cents: Math.round(tax.licensingCents / 12),
      note: 'Taxa anual dividida por 12. As fontes divergem, então usei a maior.',
      ...(known === undefined ? {} : { source: PA_LICENSING_SOURCE }),
    },
    insurance: {
      label: 'Seguro',
      when: 'monthly',
      cents: Math.round(bpOf(priceCents, base.insuranceBp) / 12),
      note: `${percent(base.insuranceBp)} do valor por ano. Muda muito com idade, cidade e modelo: uma cotação resolve.`,
      ...(kind === 'car' ? { source: OWNERSHIP_STUDY } : {}),
    },
    fuel: {
      label: 'Combustível',
      when: 'monthly',
      cents: Math.round((km * 10 * fuelPrice) / perLiter),
      note: `${String(km)} km por mês, ${String(perLiter / 10).replace('.', ',')} km por litro.`,
      ...(kind === 'car' ? { source: OWNERSHIP_STUDY } : {}),
    },
    maintenance: {
      label: 'Manutenção e pneus',
      when: 'monthly',
      cents: maintenance,
      note: `${percent(base.maintenanceBp)} do valor por ano, com um mínimo por mês.`,
      ...(kind === 'car' ? { source: OWNERSHIP_STUDY } : {}),
    },
    depreciation: {
      label: 'Desvalorização',
      when: 'monthly',
      cents: Math.round(bpOf(priceCents, VEHICLE_DEFAULTS.depreciationBp) / 12),
      cash: false,
      note: 'Cerca de 10% ao ano. Não sai da conta, mas é valor que o bem perde.',
      source: OWNERSHIP_STUDY,
    },
  }
}

export type CostPlan = Pick<PlanInput, 'kind' | 'details'>

export function planCost(
  plan: CostPlan,
  priceCents: Cents,
  context: { state: string; today: LocalDate },
): PlanCost {
  const { kind, details } = plan
  let drafts: Partial<Record<CostLineId, LineDraft>> = {}
  if (kind === 'car' || kind === 'motorcycle') {
    drafts = vehicleLines(kind, priceCents, details, context.state, context.today)
  } else if (kind === 'trip') {
    drafts = {
      trip_buffer: {
        label: 'Imprevistos',
        when: 'once',
        cents: bpOf(priceCents, TRIP_BUFFER_BP),
        note: '10% a mais, porque viagem quase sempre passa do planejado.',
      },
    }
  }
  const lines: CostLine[] = (Object.entries(drafts) as [CostLineId, LineDraft][]).map(
    ([id, draft]) => {
      const typed = details.costs?.[id]
      return {
        id,
        label: draft.label,
        when: draft.when,
        cents: typed ?? draft.cents,
        cash: draft.cash ?? true,
        basis: typed === undefined ? 'assumption' : 'user',
        note: typed === undefined ? draft.note : 'Você informou.',
        source: typed === undefined ? (draft.source ?? null) : null,
      }
    },
  )
  const replaced = details.costs?.replaced
  if (replaced !== undefined && replaced > 0) {
    lines.push({
      id: 'replaced',
      label: 'Gasto que deixa de existir',
      when: 'monthly',
      cents: -replaced,
      cash: true,
      basis: 'user',
      note: 'Você informou.',
      source: null,
    })
  }
  const sum = (pick: (line: CostLine) => boolean) =>
    sumCents(lines.filter(pick).map((l) => l.cents))
  const upfrontCents = sumCents([priceCents, sum((l) => l.when === 'once')])
  const monthlyCashCents = sum((l) => l.when === 'monthly' && l.cash)
  return {
    priceCents,
    lines,
    upfrontCents,
    monthlyCashCents,
    monthlyTotalCents: sum((l) => l.when === 'monthly'),
    firstYearCents: sumCents([upfrontCents, monthlyCashCents * 12]),
    notIncluded: NOT_INCLUDED[kind] ?? [],
  }
}
