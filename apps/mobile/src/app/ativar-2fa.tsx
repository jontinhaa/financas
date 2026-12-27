import type { TotpEnrollment } from '@financas/app-data/auth/data/authGateway.ts'
import { AUTH_ERROR_MESSAGES } from '@financas/app-data/auth/domain/errors.ts'
import { totpCodeSchema } from '@financas/app-data/auth/domain/schemas.ts'
import { useAuth } from '@financas/app-data/auth/session/useAuth.ts'
import { openURL } from 'expo-linking'
import { useCallback, useEffect, useRef, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import Svg, { Path } from 'react-native-svg'

import { AuthScreen } from '../features/auth/AuthScreen.tsx'
import { CodeField } from '../features/auth/CodeField.tsx'
import { FormError } from '../features/auth/FormError.tsx'
import { readQr } from '../features/auth/qr.ts'
import { useAuthForm } from '../features/auth/useAuthForm.ts'
import { LeaveAccount } from '../features/sync/LeaveAccount.tsx'
import { radius } from '../theme/tokens.ts'
import { Button, Card, LinkButton } from '../ui/blocks.tsx'
import { Step } from '../ui/Step.tsx'
import { Txt } from '../ui/Txt.tsx'

/** Chave em grupos de 4, para digitar à mão sem se perder. */
const groups = (secret: string) => secret.replace(/(.{4})/g, '$1 ').trim()

export default function EnrollScreen() {
  const { gateway, refresh } = useAuth()
  const [enrollment, setEnrollment] = useState<TotpEnrollment | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [code, setCode] = useState('')
  const [showQr, setShowQr] = useState(false)
  const started = useRef(false)

  const start = useCallback(() => {
    void gateway.enrollTotp().then((result) => {
      if (result.ok) setEnrollment(result.value)
      else setProblem(AUTH_ERROR_MESSAGES[result.error])
    })
  }, [gateway])
  useEffect(() => {
    if (started.current) return
    started.current = true
    start()
  }, [start])

  const form = useAuthForm(totpCodeSchema, async (values) => {
    if (enrollment === null) return { ok: false, error: 'unknown' }
    const result = await gateway.verifyEnrollment(enrollment.factorId, values.code)
    if (result.ok) await refresh()
    else setCode('')
    return result
  })
  const qr = enrollment === null ? null : readQr(enrollment.qrCode)

  return (
    <AuthScreen
      title="Ative o 2FA"
      description="Seus dados só abrem com um código do app autenticador, além da senha. Leva um minuto."
      footer={<LeaveAccount title="Sair e fazer depois" />}
    >
      <Step
        number={1}
        text="Tenha um app autenticador no celular: Google Authenticator, Microsoft Authenticator, 2FAS ou Aegis."
      />
      <Step number={2} text="Adicione o Fin4n nele.">
        {/* Do lado de quem falhou: no topo, ficava fora da vista de quem está no fim da tela. */}
        <FormError text={problem} />
        {enrollment === null ? (
          problem === null ? (
            <Txt tone="sub">Gerando a chave…</Txt>
          ) : (
            <Button
              kind="quiet"
              title="Tentar de novo"
              onPress={() => {
                setProblem(null)
                start()
              }}
            />
          )
        ) : (
          <>
            {enrollment.uri !== '' && (
              <Button
                kind="quiet"
                title="Abrir no app autenticador"
                onPress={() => {
                  setProblem(null)
                  openURL(enrollment.uri).catch(() => {
                    setProblem('Nenhum app autenticador abriu. Instale um, ou digite a chave nele.')
                  })
                }}
              />
            )}
            <Card style={styles.key}>
              <Txt as="footnote" tone="sub">
                Ou digite esta chave nele. Segure para copiar.
              </Txt>
              <Txt as="headline" tabular selectable>
                {groups(enrollment.secret)}
              </Txt>
            </Card>
            {qr !== null &&
              (showQr ? (
                <View
                  style={styles.qr}
                  accessible
                  accessibilityRole="image"
                  accessibilityLabel="QR code para adicionar o Fin4n no app autenticador"
                >
                  <Svg
                    width={200}
                    height={200}
                    viewBox={`0 0 ${String(qr.size)} ${String(qr.size)}`}
                  >
                    <Path d={qr.path} fill="#000000" />
                  </Svg>
                </View>
              ) : (
                <LinkButton
                  title="O autenticador fica em outro aparelho"
                  onPress={() => {
                    setShowQr(true)
                  }}
                />
              ))}
          </>
        )}
      </Step>
      <Step number={3} text="Digite aqui o código que ele mostra." />
      <CodeField
        value={code}
        onChange={setCode}
        onComplete={(full) => void form.submit({ code: full })}
        error={form.errors.code ?? form.formError ?? undefined}
        disabled={form.pending || enrollment === null}
      />
      <Button
        title={form.pending ? 'Conferindo…' : 'Ativar o 2FA'}
        disabled={form.pending || enrollment === null}
        onPress={() => void form.submit({ code })}
      />
    </AuthScreen>
  )
}

const styles = StyleSheet.create({
  key: { gap: 6 },
  qr: {
    alignSelf: 'center',
    padding: 14,
    borderRadius: radius.field,
    backgroundColor: '#ffffff',
  },
})
