import { useRouter } from 'expo-router'
import type { LucideIcon } from 'lucide-react-native'
import { createContext, use, useCallback, useRef, type ReactNode } from 'react'
import { ScrollView, StyleSheet, View, type ScrollViewInstance } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { color, navShade, navShadeRise, space, topShade } from '../theme/tokens.ts'
import { Glass, GlassRest, GlassScene } from './Glass.tsx'
import { ChevronLeft } from './icons.ts'
import { Press } from './Press.tsx'
import { SheetLayer, SheetProvider, useSheet } from './Sheet.tsx'
import { Txt } from './Txt.tsx'

/** Onde o conteúdo começa. A sombra do topo acaba aqui e não cobre a primeira linha. */
const TOP = 72

const ToEndContext = createContext<() => void>(() => undefined)

/** Rola até o fim da tela: para o resultado que nasce embaixo do botão que o pediu. */
export const useScrollToEnd = () => use(ToEndContext)

interface PushScreenProps {
  title: string
  children: ReactNode
  /** Botão da direita, no mesmo vidro do voltar. */
  action?: { icon: LucideIcon; label: string; onPress: () => void }
}

/** Tela que entra pela direita: título no meio e voltar em vidro. Tem a própria folha. */
export function PushScreen(props: PushScreenProps) {
  return (
    <SheetProvider>
      <Frame {...props} />
    </SheetProvider>
  )
}

function Frame({ title, children, action }: PushScreenProps) {
  const { isOpen } = useSheet()
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const scroll = useRef<ScrollViewInstance>(null)
  const toEnd = useCallback(() => {
    scroll.current?.scrollToEnd({ animated: true })
  }, [])
  return (
    <GlassScene
      content={
        <ScrollView
          ref={scroll}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          importantForAccessibility={isOpen ? 'no-hide-descendants' : 'auto'}
          style={styles.scroll}
          contentContainerStyle={{
            paddingTop: insets.top + TOP,
            paddingBottom: insets.bottom + 40,
          }}
        >
          <ToEndContext value={toEnd}>{children}</ToEndContext>
        </ScrollView>
      }
    >
      <View
        pointerEvents="none"
        style={[
          styles.edge,
          {
            height: insets.top + TOP,
            backgroundImage: topShade(insets.top + 46, insets.top + TOP),
          },
        ]}
      />
      <View pointerEvents="none" style={[styles.nav, { height: insets.bottom + navShadeRise }]} />
      <View pointerEvents="box-none" style={[styles.bar, { top: insets.top + 8 }]}>
        <Txt
          as="headline"
          align="center"
          numberOfLines={1}
          accessibilityRole="header"
          style={styles.title}
        >
          {title}
        </Txt>
        <GlassRest on={isOpen}>
          <Glass radius={24} style={styles.back}>
            <Press
              style={styles.backButton}
              accessibilityLabel="Voltar"
              onPress={() => {
                if (router.canGoBack()) router.back()
                else router.replace('/')
              }}
            >
              <ChevronLeft size={24} color={color.ink} style={{ marginLeft: -2 }} />
            </Press>
          </Glass>
          {action !== undefined && (
            <Glass radius={24} style={styles.action}>
              <Press
                style={styles.backButton}
                accessibilityLabel={action.label}
                onPress={action.onPress}
              >
                <action.icon size={22} color={color.ink} />
              </Press>
            </Glass>
          )}
        </GlassRest>
      </View>
      <SheetLayer />
    </GlassScene>
  )
}

const styles = StyleSheet.create({
  scroll: { flex: 1, backgroundColor: color.bg },
  edge: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    backgroundRepeat: 'no-repeat',
  },
  nav: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    backgroundImage: navShade,
    backgroundRepeat: 'no-repeat',
  },
  bar: {
    position: 'absolute',
    left: space.gutter,
    right: space.gutter,
    height: 48,
    justifyContent: 'center',
  },
  title: { marginHorizontal: 60 },
  back: { position: 'absolute', left: 0, width: 48, height: 48 },
  action: { position: 'absolute', right: 0, width: 48, height: 48 },
  backButton: { flex: 1, alignItems: 'center', justifyContent: 'center' },
})
