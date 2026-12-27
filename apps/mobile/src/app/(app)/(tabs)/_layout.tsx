import { useGlobalSearchParams, usePathname, useRouter } from 'expo-router'
import { TabList, Tabs, TabSlot, TabTrigger } from 'expo-router/ui'
import { useEffect } from 'react'
import { StyleSheet, useWindowDimensions, View } from 'react-native'
import { withSpring } from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { useOpenEntry } from '../../../features/entry/useOpenEntry.tsx'
import { setValuesHidden, useValuesHidden } from '../../../lib/privacy.ts'
import { color, motion, space } from '../../../theme/tokens.ts'
import { Dock, TABS } from '../../../ui/Dock.tsx'
import { Glass, GlassRest, GlassScene } from '../../../ui/Glass.tsx'
import { Eye, EyeOff, Settings } from '../../../ui/icons.ts'
import { haptic } from '../../../ui/haptics.ts'
import { Press } from '../../../ui/Press.tsx'
import { SheetLayer, SheetProvider, useSheet } from '../../../ui/Sheet.tsx'
import { ScrollEdge, ShellProvider, useShell } from '../../../ui/shell.tsx'

export default function TabsLayout() {
  return (
    <ShellProvider>
      <SheetProvider>
        <Tabs style={styles.fill}>
          <Frame />
          {/* Define as rotas das abas; quem aparece é a doca. */}
          <TabList style={styles.hidden}>
            {TABS.map((tab) => (
              <TabTrigger key={tab.name} name={tab.name} href={tab.href} />
            ))}
          </TabList>
        </Tabs>
      </SheetProvider>
    </ShellProvider>
  )
}

function Frame() {
  const path = usePathname()
  const router = useRouter()
  const sheet = useSheet()
  const openEntry = useOpenEntry()
  const insets = useSafeAreaInsets()
  const { width } = useWindowDimensions()
  const { collapsed } = useShell()
  const hidden = useValuesHidden()
  const Look = hidden ? EyeOff : Eye
  const current = TABS.find((tab) => tab.href === path) ?? TABS[0]

  // Trocou de aba: a doca volta inteira. O topo quem acerta é a aba, pela rolagem dela.
  useEffect(() => {
    collapsed.set(withSpring(0, motion.spring))
  }, [path, collapsed])

  // Veio do widget ou do atalho do ícone: já abre o lançamento.
  const { lancar } = useGlobalSearchParams<{ lancar?: string }>()
  useEffect(() => {
    if (lancar === undefined) return
    router.setParams({ lancar: undefined })
    openEntry()
  }, [lancar, router, openEntry])

  return (
    <GlassScene
      content={
        <View
          style={styles.fill}
          importantForAccessibility={sheet.isOpen ? 'no-hide-descendants' : 'auto'}
        >
          <TabSlot style={styles.fill} />
        </View>
      }
    >
      <View
        pointerEvents="box-none"
        style={StyleSheet.absoluteFill}
        importantForAccessibility={sheet.isOpen ? 'no-hide-descendants' : 'auto'}
      >
        <ScrollEdge title={current.name === 'index' ? null : current.label} />
        <GlassRest on={sheet.isOpen}>
          <Glass radius={24} style={[styles.tools, { top: insets.top + 8 }]}>
            <View style={styles.row}>
              <Press
                style={styles.tool}
                accessibilityLabel={hidden ? 'Mostrar valores' : 'Esconder valores'}
                onPress={() => {
                  haptic.tap()
                  setValuesHidden(!hidden)
                }}
              >
                <Look size={22} color={color.ink} />
              </Press>
              <Press
                style={styles.tool}
                accessibilityLabel="Ajustes"
                onPress={() => {
                  router.push('/ajustes')
                }}
              >
                <Settings size={22} color={color.ink} />
              </Press>
            </View>
          </Glass>
          <Dock
            current={current.name}
            width={width}
            onAsk={() => {
              router.push('/financin')
            }}
            onNew={() => {
              openEntry()
            }}
          />
        </GlassRest>
      </View>
      <SheetLayer />
    </GlassScene>
  )
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: color.bg },
  hidden: { display: 'none' },
  tools: { position: 'absolute', right: space.gutter, width: 100, height: 48 },
  row: { flex: 1, flexDirection: 'row' },
  tool: { flex: 1, alignItems: 'center', justifyContent: 'center' },
})
