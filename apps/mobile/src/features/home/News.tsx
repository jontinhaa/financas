/** O que chegou e espera a pessoa, num cartão só: o que falta conferir e os vigias. */
import { useRouter } from 'expo-router'
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated'

import { chart, motion } from '../../theme/tokens.ts'
import { Group, Row, Section, Tile } from '../../ui/blocks.tsx'
import { Inbox } from '../../ui/icons.ts'
import { useToCheck } from '../review/useToCheck.ts'
import { WATCH_LOOKS } from '../watch/looks.ts'
import { useFreshAlerts } from '../watch/WatchScreen.tsx'

export function News() {
  const router = useRouter()
  const waiting = useToCheck()
  const alerts = useFreshAlerts()
  const [first, ...others] = alerts
  if (waiting === null && first === undefined) return null
  return (
    <Section>
      <Animated.View entering={FadeIn.duration(motion.quick)} exiting={FadeOut.duration(80)}>
        <Group>
          {waiting !== null && (
            <Row
              leading={<Tile icon={Inbox} tint={chart[0]} />}
              title={waiting.title}
              detail={waiting.detail}
              chevron
              onPress={() => {
                router.push('/revisar')
              }}
            />
          )}
          {/* O assunto, e não "1 aviso": dá para saber se é urgente sem abrir. */}
          {first !== undefined && (
            <Row
              leading={
                <Tile
                  icon={WATCH_LOOKS[first.monitorKey].icon}
                  tint={WATCH_LOOKS[first.monitorKey].tint}
                />
              }
              title={first.title}
              titleLines={2}
              detail={
                others.length === 0
                  ? first.body
                  : others.length === 1
                    ? 'E mais 1 aviso'
                    : `E mais ${String(others.length)} avisos`
              }
              detailLines={2}
              chevron
              onPress={() => {
                router.push('/vigias')
              }}
            />
          )}
        </Group>
      </Animated.View>
    </Section>
  )
}
