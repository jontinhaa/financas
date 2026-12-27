import {
  LEDGER_ERROR_MESSAGES,
  type LedgerErrorCode,
} from '@financas/app-data/ledger/domain/errors.ts'
import { StyleSheet, View } from 'react-native'

import { space } from '../../theme/tokens.ts'
import { Button, Card } from '../../ui/blocks.tsx'
import { Txt } from '../../ui/Txt.tsx'

/** Falha dentro da tela: o que houve e tentar de novo, sem derrubar o resto. */
export function Failure({ error, onRetry }: { error: LedgerErrorCode; onRetry?: () => void }) {
  return (
    <View style={styles.gutter}>
      <Card style={styles.card}>
        <View style={styles.text} accessible accessibilityLiveRegion="polite">
          <Txt as="statement">{error === 'network' ? 'Sem conexão' : 'Não deu para carregar'}</Txt>
          <Txt as="subhead" tone="sub">
            {LEDGER_ERROR_MESSAGES[error]}
          </Txt>
        </View>
        {onRetry !== undefined && <Button title="Tentar de novo" kind="quiet" onPress={onRetry} />}
      </Card>
    </View>
  )
}

const styles = StyleSheet.create({
  gutter: { paddingHorizontal: space.gutter },
  card: { gap: 18, paddingTop: 20 },
  text: { gap: 4 },
})
