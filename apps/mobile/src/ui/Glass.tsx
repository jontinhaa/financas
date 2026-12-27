/**
 * O vidro do Fin4n, um componente só (ADR 0039).
 *
 * - iPhone com iOS 26: o material da Apple (expo-glass-effect).
 * - Android 12 ou mais novo: desfoque real do que passa atrás, tinta escura,
 *   borda de luz e brilho no topo.
 * - Aparelho antigo, ou vidro desligado nos Ajustes: a mesma peça, sólida.
 *
 * Só para o que flutua: barra de abas, botões do topo, folhas e avisos.
 * Número, lista e gráfico ficam em fundo sólido. No máximo três por tela.
 */
import { BlurTargetView, BlurView } from 'expo-blur'
import { GlassView, isLiquidGlassAvailable } from 'expo-glass-effect'
import {
  createContext,
  use,
  useEffect,
  useRef,
  useState,
  type ComponentRef,
  type ReactNode,
  type RefObject,
} from 'react'
import { StyleSheet, View, type StyleProp, type ViewProps, type ViewStyle } from 'react-native'

import { color, glass } from '../theme/tokens.ts'
import { useGlassSettings } from './glassMode.tsx'

type Target = RefObject<ComponentRef<typeof View> | null>
const TargetContext = createContext<Target | null>(null)
const RestContext = createContext(false)

/**
 * Vidro em repouso: com uma folha aberta por cima, as peças de trás ficam sólidas.
 * Quase não se vê debaixo do véu, e o celular desfoca uma peça em vez de cinco
 * enquanto a pessoa digita.
 */
export function GlassRest({ on, children }: { on: boolean; children: ReactNode }) {
  return <RestContext value={on}>{children}</RestContext>
}

/**
 * Cena com vidro: `content` é o que passa por trás; `children` é o que flutua.
 * O Android precisa saber qual árvore desfocar, e o vidro tem de ser desenhado
 * depois dela, por isso os dois vêm separados.
 */
export function GlassScene({ content, children }: { content: ReactNode; children?: ReactNode }) {
  const target = useRef<ComponentRef<typeof View>>(null)
  return (
    <View style={styles.scene}>
      <BlurTargetView ref={target} style={styles.scene}>
        {content}
      </BlurTargetView>
      <TargetContext value={target}>{children}</TargetContext>
    </View>
  )
}

export function Glass({
  radius,
  tint = glass.tint,
  style,
  contentStyle,
  children,
  ...props
}: ViewProps & {
  radius: number
  tint?: string
  contentStyle?: StyleProp<ViewStyle>
}) {
  const { mode } = useGlassSettings()
  const target = use(TargetContext)
  const resting = use(RestContext)

  if (mode === 'blur' && isLiquidGlassAvailable()) {
    return (
      <View {...props} style={[{ borderRadius: radius, boxShadow: glass.shadow }, style]}>
        <GlassView
          glassEffectStyle="regular"
          colorScheme="dark"
          style={[StyleSheet.absoluteFill, { borderRadius: radius }]}
        />
        <View style={[styles.fill, contentStyle]}>{children}</View>
      </View>
    )
  }

  const blurred = mode === 'blur' && target !== null && !resting
  return (
    <View {...props} style={[{ borderRadius: radius, boxShadow: glass.shadow }, style]}>
      {/* A borda de luz é o próprio fundo em degradê, que sobra 1 px em volta do vidro. */}
      <View
        pointerEvents="none"
        style={[styles.rim, { borderRadius: radius, backgroundImage: glass.rim }]}
      >
        <View style={[styles.inner, { borderRadius: radius - 1 }]}>
          {blurred && <Blur target={target} />}
          <View
            style={[
              StyleSheet.absoluteFill,
              {
                borderRadius: radius - 1,
                backgroundColor: blurred ? tint : glass.solid,
                boxShadow: glass.shine,
              },
            ]}
          />
        </View>
      </View>
      <View style={[styles.fill, { borderRadius: radius }, contentStyle]}>{children}</View>
    </View>
  )
}

/**
 * Há relato de o desfoque só aparecer no Android depois que a intensidade muda
 * (expo/expo#55859). Monta um ponto abaixo e acerta no quadro seguinte.
 */
function Blur({ target }: { target: Target }) {
  const [intensity, setIntensity] = useState<number>(glass.intensity - 1)
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      setIntensity(glass.intensity)
    })
    return () => {
      cancelAnimationFrame(frame)
    }
  }, [])
  return (
    <BlurView
      blurTarget={target}
      blurMethod="dimezisBlurViewSdk31Plus"
      tint="dark"
      intensity={intensity}
      style={StyleSheet.absoluteFill}
    />
  )
}

const styles = StyleSheet.create({
  scene: { flex: 1, backgroundColor: color.bg },
  // Sem repetir: com altura quebrada, a primeira linha do degradê voltaria no fim.
  rim: {
    position: 'absolute',
    inset: 0,
    padding: 1,
    overflow: 'hidden',
    backgroundRepeat: 'no-repeat',
  },
  inner: { flex: 1, overflow: 'hidden', backgroundColor: color.bg },
  fill: { flex: 1, overflow: 'hidden' },
})
