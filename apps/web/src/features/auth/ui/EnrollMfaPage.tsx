import { useEffect, useRef, useState } from 'react'

import { Button } from '../../../components/ui/button.tsx'
import type { TotpEnrollment } from '@financas/app-data/auth/data/authGateway.ts'
import type { AuthErrorCode } from '@financas/app-data/auth/domain/errors.ts'
import { totpCodeSchema } from '@financas/app-data/auth/domain/schemas.ts'
import { useAuth } from '@financas/app-data/auth/session/useAuth.ts'
import { AuthLayout } from './AuthLayout.tsx'
import { CopyButton } from './CopyButton.tsx'
import { FormError } from './FormError.tsx'
import { SignOutButton } from './SignOutButton.tsx'
import { TotpCodeField } from './TotpCodeField.tsx'
import { formValues, useAuthForm } from './useAuthForm.ts'

/** Segredo em grupos de 4 para digitar à mão sem se perder. */
function groupSecret(secret: string): string {
  return secret.replace(/(.{4})/g, '$1 ').trim()
}

export function EnrollMfaPage() {
  const { gateway, refresh } = useAuth()
  const [enrollment, setEnrollment] = useState<TotpEnrollment | null>(null)
  const [startError, setStartError] = useState<AuthErrorCode | null>(null)
  const started = useRef(false)

  useEffect(() => {
    if (started.current) return
    started.current = true
    void gateway.enrollTotp().then((result) => {
      if (result.ok) setEnrollment(result.value)
      else setStartError(result.error)
    })
  }, [gateway])

  const formRef = useRef<HTMLFormElement>(null)

  const form = useAuthForm(
    totpCodeSchema,
    async ({ code }) => {
      if (enrollment === null) return undefined
      const result = await gateway.verifyEnrollment(enrollment.factorId, code)
      if (result.ok) await refresh()
      return result
    },
    formRef,
  )

  return (
    <AuthLayout
      title="Ative o 2FA"
      description="Seus dados só abrem com um código do app autenticador, além da senha. Leva um minuto."
      footer={<SignOutButton label="Sair e fazer depois" />}
    >
      <FormError code={startError} />
      <ol className="flex list-decimal flex-col gap-4 pl-5 text-sm">
        <li>
          Instale um app autenticador: Google Authenticator, Microsoft Authenticator, 2FAS ou Aegis.
        </li>
        <li className="flex flex-col gap-3">
          <span>No app, adicione uma conta lendo este QR code.</span>
          {enrollment === null ? (
            startError === null && (
              <p className="text-muted-foreground" role="status">
                Gerando o QR code…
              </p>
            )
          ) : (
            <>
              <img
                src={enrollment.qrCode}
                alt="QR code para adicionar o Fin4n no app autenticador"
                width={192}
                height={192}
                className="self-center rounded-lg bg-white p-2"
              />
              <details className="rounded-lg border p-3">
                <summary className="cursor-pointer font-medium">
                  Não consegue ler? Digite a chave
                </summary>
                <p className="mt-2 font-mono text-sm break-all tabular-nums">
                  {groupSecret(enrollment.secret)}
                </p>
                <div className="mt-2">
                  <CopyButton text={enrollment.secret} label="Copiar chave" />
                </div>
              </details>
            </>
          )}
        </li>
        <li>Digite o código de 6 números que o app mostra.</li>
      </ol>
      <form
        ref={formRef}
        noValidate
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault()
          void form.submit(formValues(e.currentTarget))
        }}
      >
        <FormError code={form.formError} />
        <TotpCodeField error={form.errors.code} />
        <Button type="submit" disabled={form.pending || enrollment === null}>
          {form.pending ? 'Conferindo…' : 'Ativar 2FA'}
        </Button>
      </form>
    </AuthLayout>
  )
}
