/**
 * A lupa (ADR 0037) dentro da busca: além de lançamentos, acha a tela que responde. A
 * busca é no aparelho; a IA só entra no toque, e o texto dela nunca aparece.
 */
import { lensAiNote, lensHeadline, LENS_TEXTS } from '@financas/app-data/lens/domain/texts.ts'
import type { LensView } from '@financas/app-data/lens/session/useLens.ts'
import { CATALOG, type CatalogEntry } from '@financas/core'
import { useRouter } from 'expo-router'
import { StyleSheet } from 'react-native'

import { chart } from '../../theme/tokens.ts'
import { Group, LinkButton, Row, Section, Tile } from '../../ui/blocks.tsx'
import { ChartPie } from '../../ui/icons.ts'
import { Txt } from '../../ui/Txt.tsx'
import { screenHref } from '../panels/places.ts'

const BY_ID: ReadonlyMap<string, CatalogEntry> = new Map(CATALOG.map((e) => [e.id, e]))
const MAX_SCREENS = 3

/** Só telas que já existem: aqui não há "em breve". */
function screensOf({ answer }: LensView): CatalogEntry[] {
  if (answer === null) return []
  return [answer.match, ...answer.alternatives]
    .flatMap((id) => BY_ID.get(id ?? '') ?? [])
    .filter((entry) => entry.status === 'ready')
    .slice(0, MAX_SCREENS)
}

/** A resposta certa vem antes dos lançamentos; as telas só parecidas, depois. */
export const isExact = ({ answer }: LensView): boolean =>
  answer !== null && (answer.coverage === 'exact' || answer.excluded !== null)

export const hasScreens = (view: LensView): boolean => screensOf(view).length > 0

export function LensScreens({ view, onAsk }: { view: LensView; onAsk: () => void }) {
  const router = useRouter()
  const screens = screensOf(view)
  const { answer, aiError } = view
  if (answer === null) return null
  const sure = isExact(view)
  return (
    <Section title={sure ? 'A tela que responde' : 'Telas'}>
      {(view.byAi || answer.excluded !== null) && (
        <Txt as="subhead" tone="sub" style={styles.headline} accessibilityLiveRegion="polite">
          {lensHeadline(answer, BY_ID, view.byAi)}
        </Txt>
      )}
      {screens.length > 0 && (
        <Group>
          {(sure && !view.byAi ? screens.slice(0, 1) : screens).map((entry) => (
            <Row
              key={entry.id}
              leading={<Tile icon={ChartPie} tint={chart[5]} />}
              title={entry.title}
              detail={entry.summary}
              detailLines={2}
              chevron
              onPress={() => {
                router.push(screenHref(entry.id))
              }}
            />
          ))}
        </Group>
      )}
      {aiError !== null && (
        <Txt as="footnote" tone="sub" style={styles.note} accessibilityLiveRegion="polite">
          {aiError === 'ai_off'
            ? 'A ajuda da IA está desligada. Dá para ligar em Ajustes, em Financin.'
            : lensAiNote(aiError)}
        </Txt>
      )}
      {!view.answered && aiError === null && (
        <LinkButton
          title={view.loading ? LENS_TEXTS.asking : 'Achar a tela com a IA'}
          onPress={onAsk}
        />
      )}
    </Section>
  )
}

const styles = StyleSheet.create({
  headline: { marginTop: -8, marginBottom: 12 },
  note: { marginTop: 8, paddingHorizontal: 16 },
})
