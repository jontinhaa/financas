/**
 * Design system do app de celular: o tema Noite do site (ADR 0033) com a
 * organização e as medidas da direção visual aprovada (ADR 0039).
 * Fonte da verdade daqui: nada de cor, raio, espaço ou fonte solto nas telas.
 */
import type { TextStyle } from 'react-native'

export const color = {
  bg: '#000000',
  card: '#141416',
  cardPressed: '#1c1c1f',
  muted: '#1c1c1f',
  fill: '#2a2a2f',
  line: '#262629',
  ink: '#f5f5f7',
  sub: '#a1a1aa',
  /** Setas e texto de apoio: 4,5:1 sobre o cartão. */
  faint: '#85858f',
  /** Traço apagado: barra da média, o que falta de uma linha. 3:1 sobre o cartão. */
  trace: '#676771',
  traceDim: '#34343a',
  link: '#4da3ff',
  income: '#32d65f',
  expense: '#ff5a4f',
  expenseText: '#ff8a82',
  expenseSoft: '#2c100e',
  warning: '#ffa826',
  onInk: '#000000',
  /** Lista dentro da folha de vidro: mais clara que o vidro, nunca um buraco. */
  onGlass: 'rgba(255,255,255,0.07)',
  lineOnGlass: 'rgba(255,255,255,0.1)',
  /** Texto e ícone da aba que não está na tela. */
  tabIdle: '#e0e0e6',
} as const

/** Categorias, na ordem fixa do ADR 0036. Sem verde nem vermelho, que são do dinheiro. */
export const chart = [
  '#338ced',
  '#e76624',
  '#00a888',
  '#d28e05',
  '#e24d8b',
  '#9887ef',
  '#b9772e',
  '#22a9c4',
] as const

export const glass = {
  /** Tinta sobre o desfoque: no pior caso (branco por trás), o texto fica em 5,2:1. */
  tint: 'rgba(36,36,40,0.7)',
  sheetTint: 'rgba(28,28,31,0.86)',
  /** Aparelho sem desfoque: a mesma peça, quase opaca. */
  solid: 'rgba(32,32,36,0.97)',
  rim: 'linear-gradient(155deg, rgba(255,255,255,0.5), rgba(255,255,255,0.1) 32%, rgba(255,255,255,0.05) 62%, rgba(255,255,255,0.28))',
  shine: 'inset 0px 10px 18px -12px rgba(255,255,255,0.16)',
  shadow: '0px 10px 30px rgba(0,0,0,0.42)',
  intensity: 62,
} as const

/**
 * Sombra do topo: o conteúdo some antes de chegar nos botões, sem linha de
 * corte. `solid` é até onde fica preto (a barra do Android); `end`, onde acaba.
 */
export function topShade(solid: number, end: number): string {
  const at = (part: number) => `${String(Math.round(solid + (end - solid) * part))}px`
  return `linear-gradient(#000000 ${at(0)}, rgba(0,0,0,0.9) ${at(0.3)}, rgba(0,0,0,0.62) ${at(0.6)}, rgba(0,0,0,0.24) ${at(0.84)}, rgba(0,0,0,0) ${at(1)})`
}

/** Sombra da doca: a mesma curva de cabeça para baixo, em `dockShadeRise` acima das peças. */
export const dockShadeRise = 44
export const dockShade =
  'linear-gradient(rgba(0,0,0,0), rgba(0,0,0,0.24) 9px, rgba(0,0,0,0.62) 21px, rgba(0,0,0,0.9) 35px, #000000 50px)'

/** Atrás dos botões do Android nas telas sem doca. A altura é a dos botões mais `navShadeRise`. */
export const navShadeRise = 28
export const navShade = 'linear-gradient(rgba(0,0,0,0), rgba(0,0,0,0.82) 28px, #000000 44px)'

export const space = { gutter: 16, gap: 10, section: 32, row: 64, touch: 48 } as const
export const radius = { card: 26, tile: 13, sheet: 36, field: 20 } as const

/** Mistura de cor sobre o cartão, para o fundo e o traço dos ícones de categoria. */
export function mix(from: string, to: string, amount: number): string {
  const part = (hex: string, i: number) => Number.parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16)
  return `#${[0, 1, 2]
    .map((i) =>
      Math.round(part(from, i) * amount + part(to, i) * (1 - amount))
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`
}

const inter = 'Inter'
const display = 'InterDisplay'

/** Escala no padrão do iPhone: 34, 22, 17, 15 e 13, com títulos grandes à esquerda. */
export const type = {
  hero: { fontFamily: display, fontWeight: 700, fontSize: 56, lineHeight: 61, letterSpacing: -2.2 },
  /** O mesmo tamanho para palavra: com 61, a perna do "g" e do "ç" saía cortada. */
  word: { fontFamily: display, fontWeight: 700, fontSize: 56, lineHeight: 68, letterSpacing: -2 },
  heroSmall: {
    fontFamily: display,
    fontWeight: 700,
    fontSize: 44,
    lineHeight: 49,
    letterSpacing: -1.6,
  },
  verdict: {
    fontFamily: display,
    fontWeight: 700,
    fontSize: 38,
    lineHeight: 46,
    letterSpacing: -1.2,
  },
  largeTitle: {
    fontFamily: display,
    fontWeight: 700,
    fontSize: 34,
    lineHeight: 41,
    letterSpacing: -0.8,
  },
  number: {
    fontFamily: display,
    fontWeight: 700,
    fontSize: 26,
    lineHeight: 32,
    letterSpacing: -0.6,
  },
  title: {
    fontFamily: display,
    fontWeight: 700,
    fontSize: 22,
    lineHeight: 28,
    letterSpacing: -0.4,
  },
  statement: {
    fontFamily: display,
    fontWeight: 600,
    fontSize: 20,
    lineHeight: 25,
    letterSpacing: -0.3,
  },
  headline: {
    fontFamily: inter,
    fontWeight: 600,
    fontSize: 17,
    lineHeight: 22,
    letterSpacing: -0.2,
  },
  body: { fontFamily: inter, fontWeight: 400, fontSize: 17, lineHeight: 24, letterSpacing: -0.2 },
  bodyMedium: {
    fontFamily: inter,
    fontWeight: 500,
    fontSize: 17,
    lineHeight: 22,
    letterSpacing: -0.2,
  },
  subhead: { fontFamily: inter, fontWeight: 400, fontSize: 15, lineHeight: 20 },
  subheadMedium: { fontFamily: inter, fontWeight: 500, fontSize: 15, lineHeight: 20 },
  footnote: { fontFamily: inter, fontWeight: 400, fontSize: 14, lineHeight: 19 },
  caption: { fontFamily: inter, fontWeight: 400, fontSize: 13, lineHeight: 18 },
  tab: { fontFamily: inter, fontWeight: 600, fontSize: 11, lineHeight: 14, letterSpacing: -0.1 },
} as const satisfies Record<string, TextStyle>

export type TypeName = keyof typeof type

/**
 * Movimento (funcoes-e-motion.md): tudo na thread da interface e interrompível.
 * Com "remover animações" ligado no Android, o Reanimated vai direto ao fim.
 */
export const motion = {
  /** O dedo encostou: resposta imediata, sem balanço. */
  press: { damping: 36, stiffness: 520, mass: 0.8 },
  spring: { damping: 28, stiffness: 260, mass: 0.9 },
  sheet: { damping: 34, stiffness: 300, mass: 1 },
  /** O que o dedo soltou com velocidade. */
  fling: { damping: 26, stiffness: 280, mass: 1 },
  /** Número que muda de valor. */
  number: { damping: 26, stiffness: 170, mass: 1 },
  quick: 180,
  draw: 900,
} as const
