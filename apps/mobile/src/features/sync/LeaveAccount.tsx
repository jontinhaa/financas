/**
 * Sair da conta, de qualquer tela: o que ainda não subiu só existe neste aparelho,
 * então o primeiro toque avisa e o segundo apaga.
 */
import { SIGN_OUT_EVERYWHERE_FAILED } from '@financas/app-data/auth/domain/errors.ts'
import { useAuth } from '@financas/app-data/auth/session/useAuth.ts'
import { useRef, useState } from 'react'
import { StyleSheet, View } from 'react-native'

import { Button, LinkButton } from '../../ui/blocks.tsx'
import { Txt } from '../../ui/Txt.tsx'
import { useLocalLedger } from './LedgerDoor.tsx'
import { lossText } from './texts.ts'

export function LeaveAccount({
  title = 'Sair da conta',
  kind = 'link',
  everywhere = false,
}: {
  title?: string
  kind?: 'link' | 'button'
  /** Encerra também as sessões dos outros aparelhos. */
  everywhere?: boolean
}) {
  const ledger = useLocalLedger()
  const { signOut } = useAuth()
  const [warning, setWarning] = useState<string | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [leaving, setLeaving] = useState(false)
  const busy = useRef(false)

  const leave = async () => {
    if (busy.current) return
    busy.current = true
    const waiting = warning === null ? await ledger.countWaiting() : 0
    if (waiting > 0) {
      setWarning(lossText(waiting))
      busy.current = false
      return
    }
    setLeaving(true)
    setProblem(null)
    const result = await (everywhere
      ? signOut('global', 'signed_out_everywhere')
      : signOut('local'))
    if (!result.ok) setProblem(SIGN_OUT_EVERYWHERE_FAILED)
    setLeaving(false)
    busy.current = false
  }

  const name = leaving ? 'Saindo…' : warning === null ? title : 'Sair e perder'
  return (
    <View style={styles.wrap}>
      {warning !== null && (
        <Txt align={kind === 'link' ? 'center' : 'left'} accessibilityLiveRegion="polite">
          {warning}
        </Txt>
      )}
      {problem !== null && (
        <Txt tone="expenseText" accessibilityLiveRegion="assertive">
          {problem}
        </Txt>
      )}
      {kind === 'link' ? (
        <LinkButton title={name} onPress={() => void leave()} />
      ) : (
        <Button
          kind={warning === null ? 'quiet' : 'danger'}
          title={name}
          disabled={leaving}
          onPress={() => void leave()}
        />
      )}
    </View>
  )
}

const styles = StyleSheet.create({ wrap: { gap: 14 } })
