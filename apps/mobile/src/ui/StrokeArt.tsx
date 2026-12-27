/**
 * A assinatura do app: cada desejo é um desenho feito com um traço só, o mesmo
 * da marca, e o traço se completa conforme a pessoa guarda.
 */
import { useEffect } from 'react'
import Animated, {
  Easing,
  useAnimatedProps,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated'
import Svg, { Circle, G, Path } from 'react-native-svg'

import { color, motion } from '../theme/tokens.ts'

const AnimatedPath = Animated.createAnimatedComponent(Path)

/** Caminho, comprimento (medido uma vez) e pontos. Todos na mesma grade de 320 x 152. */
export const STROKES = {
  car: {
    d: 'M20 116H52A24 24 0 0 1 100 116H212A24 24 0 0 1 260 116H300V94Q300 78 283 75L248 69L208 34Q200 27 189 27H116Q105 27 98 36L72 69L38 76Q20 80 20 98V116',
    length: 714,
    dots: [
      [76, 117],
      [236, 117],
    ],
  },
  laptop: {
    d: 'M62 110V46Q62 28 80 28H240Q258 28 258 46V110L292 136H28L62 110',
    length: 696,
    dots: [],
  },
  /** Rede de descanso: o traço passa duas vezes no segundo esteio, para o pano ter dois lados. */
  trip: {
    d: 'M28 138V30C90 160 230 160 292 30V138V30C230 92 90 92 28 30',
    length: 957,
    dots: [],
  },
  motorcycle: {
    d: 'M104 112A28 28 0 1 1 48 112A28 28 0 1 1 104 112H164L198 66H108H198L186 34H164H186L216 112A28 28 0 1 1 272 112A28 28 0 1 1 216 112',
    length: 812,
    dots: [],
  },
  /** Sacola: para o desejo que não tem desenho próprio. */
  bag: {
    d: 'M126 78V50Q126 24 160 24Q194 24 194 50V56H232L244 138H76L88 56H194',
    length: 610,
    dots: [],
  },
  /** A marca: o 4 que vira n, na proporção do logotipo (ADR 0034). */
  mark: {
    d: 'M152.8 141.4V22.6L101.6 108.7H152.8V100.5Q152.8 63.5 185.6 63.5Q218.4 63.5 218.4 100.5V141.4',
    length: 433,
    dots: [],
  },
} as const satisfies Record<
  string,
  { d: string; length: number; dots: readonly (readonly [number, number])[] }
>

export type StrokeName = keyof typeof STROKES

export function StrokeArt({
  name,
  progress,
  width,
  tint = color.ink,
}: {
  name: StrokeName
  /** 0 a 1. */
  progress: number
  width: number
  /** Cor do traço completo, para fundo claro. */
  tint?: string
}) {
  const art = STROKES[name]
  const reduced = useReducedMotion()
  const target = Math.max(0, Math.min(1, progress))
  const drawn = useSharedValue(reduced ? target : 0)

  useEffect(() => {
    drawn.set(
      reduced
        ? target
        : withTiming(target, { duration: motion.draw, easing: Easing.bezier(0.22, 1, 0.36, 1) }),
    )
  }, [drawn, reduced, target])

  const animated = useAnimatedProps(() => ({
    strokeDasharray: [art.length * drawn.get(), art.length + 40],
    // Com zero, a ponta redonda ainda desenharia um ponto.
    strokeOpacity: drawn.get() > 0.002 ? 1 : 0,
  }))

  const line = {
    d: art.d,
    fill: 'none',
    strokeWidth: 12,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
  } as const
  return (
    <Svg width={width} height={(width * 140) / 308} viewBox="6 12 308 140" accessible={false}>
      {target < 1 && <Path {...line} stroke={color.traceDim} />}
      <AnimatedPath {...line} stroke={tint} animatedProps={animated} />
      <G fill={target >= 1 ? tint : color.trace}>
        {art.dots.map(([cx, cy]) => (
          <Circle key={`${String(cx)}-${String(cy)}`} cx={cx} cy={cy} r={9} />
        ))}
      </G>
    </Svg>
  )
}
