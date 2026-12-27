import { toLocalDate } from '@financas/core'
import { useRef, useState } from 'react'
import { Link } from 'react-router'

import { FormField } from '../../components/form-field.tsx'
import { Alert } from '../../components/ui/alert.tsx'
import { Button } from '../../components/ui/button.tsx'
import { Input } from '../../components/ui/input.tsx'
import { downloadText } from '../../lib/download.ts'
import { PATHS } from '@financas/app-data/auth/domain/authStep.ts'
import { AUTH_ERROR_MESSAGES, type AuthErrorCode } from '@financas/app-data/auth/domain/errors.ts'
import { deleteAccountSchema, totpCodeSchema } from '@financas/app-data/auth/domain/schemas.ts'
import { useAuth } from '@financas/app-data/auth/session/useAuth.ts'
import { FormError } from '../auth/ui/FormError.tsx'
import { TotpCodeField } from '../auth/ui/TotpCodeField.tsx'
import { formValues, useAuthForm } from '../auth/ui/useAuthForm.ts'
import { PRIVACY_POLICY_VERSION } from '@financas/app-data/legal/policy.ts'
import { SettingsItem, SettingsSection } from './SettingsSection.tsx'

function DeleteAccount() {
  const { gateway, signOut } = useAuth()
  const [email, setEmail] = useState<string | null>(null)
  const [needsCode, setNeedsCode] = useState(false)
  /** O servidor pede o código antes de olhar o e-mail: errado, volta para o campo dele. */
  const [wrongEmail, setWrongEmail] = useState(false)

  async function tryDelete(typedEmail: string) {
    const result = await gateway.deleteAccount(typedEmail)
    if (!result.ok && result.error === 'reauth_required') {
      setEmail(typedEmail)
      setNeedsCode(true)
    }
    if (result.ok) await signOut('local', 'account_deleted')
    return result
  }

  const emailFormRef = useRef<HTMLFormElement>(null)

  const emailForm = useAuthForm(
    deleteAccountSchema,
    ({ email: typed }) => tryDelete(typed),
    emailFormRef,
  )
  const codeFormRef = useRef<HTMLFormElement>(null)
  const codeForm = useAuthForm(
    totpCodeSchema,
    async ({ code }) => {
      const verified = await gateway.verifyTotp(code)
      if (!verified.ok || email === null) return verified
      const result = await tryDelete(email)
      if (!result.ok && result.error === 'email_mismatch') {
        setWrongEmail(true)
        setNeedsCode(false)
      }
      return result
    },
    codeFormRef,
  )

  if (needsCode) {
    return (
      <form
        ref={codeFormRef}
        noValidate
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault()
          void codeForm.submit(formValues(e.currentTarget))
        }}
      >
        <Alert variant="warning">
          Por segurança, confirme o código do app autenticador para excluir a conta.
        </Alert>
        <FormError code={codeForm.formError} />
        <TotpCodeField error={codeForm.errors.code} />
        <div>
          <Button type="submit" variant="destructive" disabled={codeForm.pending}>
            {codeForm.pending ? 'Excluindo…' : 'Confirmar e excluir'}
          </Button>
        </div>
      </form>
    )
  }

  return (
    <form
      ref={emailFormRef}
      noValidate
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault()
        void emailForm.submit(formValues(e.currentTarget))
      }}
    >
      <p className="text-sm">
        Apaga a conta e <strong>todos</strong> os dados na hora, sem volta. Se quiser guardar alguma
        coisa, exporte antes.
      </p>
      <FormError code={emailForm.formError} />
      <FormField
        label="Digite o e-mail da conta para confirmar"
        error={
          emailForm.errors.email ?? (wrongEmail ? AUTH_ERROR_MESSAGES.email_mismatch : undefined)
        }
      >
        {(control) => (
          <Input
            {...control}
            name="email"
            type="email"
            autoComplete="off"
            inputMode="email"
            defaultValue={email ?? ''}
            onChange={() => {
              setWrongEmail(false)
            }}
          />
        )}
      </FormField>
      <div>
        <Button type="submit" variant="destructive" disabled={emailForm.pending}>
          {emailForm.pending ? 'Excluindo…' : 'Excluir minha conta'}
        </Button>
      </div>
    </form>
  )
}

export function PrivacySection() {
  const { gateway } = useAuth()
  const [exportError, setExportError] = useState<AuthErrorCode | null>(null)
  const [exporting, setExporting] = useState(false)

  return (
    <SettingsSection
      id="privacidade"
      title="Privacidade e dados"
      description="Seus direitos pela LGPD, sem precisar pedir."
    >
      <SettingsItem title="Política de privacidade">
        <p className="text-sm">
          Você aceitou a versão {PRIVACY_POLICY_VERSION}.{' '}
          <Link className="text-link underline underline-offset-4" to={PATHS.privacy}>
            Ler a política
          </Link>
        </p>
      </SettingsItem>

      <SettingsItem title="Exportar meus dados">
        <p className="text-sm">
          Baixa tudo o que é seu num arquivo JSON: contas, lançamentos, regras e histórico.
        </p>
        <FormError code={exportError} />
        <div>
          <Button
            variant="outline"
            disabled={exporting}
            onClick={() => {
              setExporting(true)
              void gateway.exportData().then((result) => {
                setExporting(false)
                if (!result.ok) {
                  setExportError(result.error)
                  return
                }
                setExportError(null)
                // Data de Belém (regra 2), não UTC: depois das 21h o UTC já é amanhã.
                const today = toLocalDate(new Date())
                downloadText(
                  `financas-meus-dados-${today}.json`,
                  JSON.stringify(result.value, null, 2),
                  'application/json',
                )
              })
            }}
          >
            {exporting ? 'Preparando…' : 'Exportar dados'}
          </Button>
        </div>
      </SettingsItem>

      <SettingsItem title="Excluir conta">
        <DeleteAccount />
      </SettingsItem>
    </SettingsSection>
  )
}
