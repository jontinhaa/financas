import { useAuth } from '@financas/app-data/auth/session/useAuth.ts'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Share, StyleSheet, useWindowDimensions, View } from 'react-native'

import { AuthScreen } from '../features/auth/AuthScreen.tsx'
import { codesFile, codesProblem } from '../features/auth/codesText.ts'
import { LeaveAccount } from '../features/sync/LeaveAccount.tsx'
import { saveToPhone } from '../lib/files.ts'
import { phone } from '../lib/phone.ts'
import { Button, Card } from '../ui/blocks.tsx'
import { CheckLine } from '../ui/CheckLine.tsx'
import { Txt } from '../ui/Txt.tsx'

/** Largura em que dois códigos cabem lado a lado, já contando a letra do aparelho. */
const TWO_COLUMNS = 390
const CODES_FILE = 'fin4n-codigos-de-recuperacao.txt'

export default function RecoveryCodesScreen() {
  const { width, fontScale } = useWindowDimensions()
  const wide = width / Math.max(1, fontScale) >= TWO_COLUMNS
  const { gateway, pendingRecoveryCodes, showRecoveryCodes, finishRecoveryCodes } = useAuth()
  const [problem, setProblem] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)
  /** Onde os códigos ficaram, depois de salvar. */
  const [kept, setKept] = useState<string | null>(null)
  const [finishing, setFinishing] = useState(false)
  const generating = useRef(false)

  const generate = useCallback(() => {
    generating.current = true
    void gateway.regenerateRecoveryCodes().then((result) => {
      if (result.ok) showRecoveryCodes(result.value)
      else setProblem(codesProblem(result.error))
      generating.current = false
    })
  }, [gateway, showRecoveryCodes])

  // Chegou sem códigos na mão (2FA recém-ativado, ou o app fechou antes do "Guardei"):
  // gera um lote agora. O anterior, se havia, nunca valeu. Depois do "Continuar" não:
  // apagaria o lote recém-confirmado.
  useEffect(() => {
    if (pendingRecoveryCodes !== null || generating.current || problem !== null || finishing) return
    generate()
  }, [generate, pendingRecoveryCodes, problem, finishing])

  // Os códigos não ficam na miniatura da lista de aplicativos abertos.
  useEffect(() => {
    phone?.hideInRecents?.(true)
    return () => {
      phone?.hideInRecents?.(false)
    }
  }, [])

  const codes = pendingRecoveryCodes ?? []
  const finish = async () => {
    setFinishing(true)
    setProblem(null)
    const result = await finishRecoveryCodes()
    if (!result.ok) {
      setProblem(codesProblem(result.error))
      setFinishing(false)
    }
  }

  return (
    <AuthScreen
      title="Guarde os códigos de recuperação"
      description="Se perder o celular, um destes códigos deixa você entrar. Eles aparecem só agora."
      error={problem}
      footer={<LeaveAccount />}
    >
      {codes.length === 0 ? (
        problem === null ? (
          <Txt tone="sub">Gerando os códigos…</Txt>
        ) : (
          <Button
            kind="quiet"
            title="Tentar de novo"
            onPress={() => {
              setProblem(null)
            }}
          />
        )
      ) : (
        <>
          <Card>
            <View style={wide ? styles.codes : styles.column}>
              {codes.map((code) => (
                <Txt key={code} as="bodyMedium" tabular selectable style={wide && styles.half}>
                  {code}
                </Txt>
              ))}
            </View>
          </Card>
          <Txt as="subhead" tone="sub">
            Guarde fora deste celular: gerenciador de senhas, papel na gaveta. Quem tiver um código
            e a sua senha consegue entrar.
          </Txt>
          <View style={styles.ways}>
            <View style={styles.way}>
              <Button
                kind="quiet"
                title="Mandar"
                label="Mandar os códigos para outro app"
                onPress={() =>
                  void Share.share({ message: codesFile(codes) }).catch(() => undefined)
                }
              />
            </View>
            <View style={styles.way}>
              <Button
                kind="quiet"
                title="Salvar"
                label="Salvar os códigos num arquivo"
                onPress={() =>
                  void saveToPhone(CODES_FILE, 'text/plain', codesFile(codes)).then((outcome) => {
                    if (outcome === 'cancelled') return
                    setProblem(
                      outcome === 'saved'
                        ? null
                        : 'Não deu para salvar. Tente outra pasta ou mande para outro app.',
                    )
                    if (outcome === 'saved')
                      setKept(`Salvos no arquivo ${CODES_FILE}, na pasta que você escolheu.`)
                  })
                }
              />
            </View>
          </View>
          {kept !== null && (
            <Txt as="subhead" accessibilityLiveRegion="polite">
              {kept}
            </Txt>
          )}
          <CheckLine
            text="Guardei os códigos num lugar seguro."
            checked={saved}
            onChange={setSaved}
          />
          <Button
            title={finishing ? 'Só um instante…' : 'Continuar'}
            disabled={!saved || finishing}
            onPress={() => void finish()}
          />
        </>
      )}
    </AuthScreen>
  )
}

const styles = StyleSheet.create({
  codes: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 12 },
  column: { gap: 12 },
  half: { width: '50%' },
  ways: { flexDirection: 'row', gap: 10 },
  way: { flex: 1 },
})
