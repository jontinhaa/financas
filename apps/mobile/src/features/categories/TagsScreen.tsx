/** Tags: marcam lançamentos de categorias diferentes que são do mesmo assunto. */
import { LEDGER_ERROR_MESSAGES } from '@financas/app-data/ledger/domain/errors.ts'
import type { Tag as LedgerTag } from '@financas/app-data/ledger/domain/types.ts'
import { useLedgerData, useLedgerGateway } from '@financas/app-data/ledger/session/useLedger.ts'
import { TAG_NAME_MAX_LENGTH } from '@financas/core'
import { StyleSheet, View } from 'react-native'

import { chart } from '../../theme/tokens.ts'
import { Button, Empty, Group, Row, Section, Tile } from '../../ui/blocks.tsx'
import { Tag } from '../../ui/icons.ts'
import { PushScreen } from '../../ui/PushScreen.tsx'
import { useSheet } from '../../ui/Sheet.tsx'
import { ScreenSkeleton } from '../../ui/Skeleton.tsx'
import { Txt } from '../../ui/Txt.tsx'
import { useAction } from '../../ui/useAction.ts'
import { CreateField } from '../entry/pickers.tsx'
import { Failure } from '../session/Failure.tsx'

export function TagsScreen() {
  const data = useLedgerData()
  return (
    <PushScreen title="Tags">
      {data.status === 'loading' && <ScreenSkeleton />}
      {data.status === 'error' && <Failure error={data.error ?? 'unknown'} onRetry={data.reload} />}
      {data.status === 'ready' && <Tags />}
    </PushScreen>
  )
}

function Tags() {
  const gateway = useLedgerGateway()
  const { tags, reload } = useLedgerData()
  const sheet = useSheet()
  return (
    <>
      <Section first>
        <CreateField
          label="Nova tag"
          example="Viagem"
          maxLength={TAG_NAME_MAX_LENGTH}
          onCreate={async (name) => {
            const created = await gateway.createTag(name)
            if (!created.ok) return LEDGER_ERROR_MESSAGES[created.error]
            reload()
            return null
          }}
        />
      </Section>
      <Section>
        {tags.length === 0 ? (
          <Empty
            icon={Tag}
            title="Nenhuma tag ainda"
            text="Junte os gastos de uma viagem ou de uma reforma sem mudar a categoria deles."
          />
        ) : (
          <Group>
            {tags.map((tag) => (
              <Row
                key={tag.id}
                leading={<Tile icon={Tag} tint={chart[4]} />}
                title={tag.name}
                chevron
                onPress={() => {
                  sheet.open({ title: tag.name, body: <RemoveTag tag={tag} /> })
                }}
              />
            ))}
          </Group>
        )}
      </Section>
    </>
  )
}

function RemoveTag({ tag }: { tag: LedgerTag }) {
  const gateway = useLedgerGateway()
  const { reload } = useLedgerData()
  const { close } = useSheet()
  const { run, saving } = useAction()
  return (
    <View style={styles.form}>
      <Txt>Excluir tira a tag de todos os lançamentos. Os lançamentos ficam.</Txt>
      <Button
        kind="danger"
        title={saving ? 'Excluindo…' : 'Excluir a tag'}
        disabled={saving}
        onPress={() =>
          void run(() => gateway.deleteTag(tag.id), `${tag.name} saiu dos lançamentos.`).then(
            (done) => {
              if (!done) return
              reload()
              close()
            },
          )
        }
      />
    </View>
  )
}

const styles = StyleSheet.create({ form: { gap: 16 } })
