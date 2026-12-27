import { useEffect, useState } from 'react'

import { Alert } from '../../components/ui/alert.tsx'
import { Button } from '../../components/ui/button.tsx'
import type { SecurityEvent } from '@financas/app-data/auth/data/authGateway.ts'
import { PATHS } from '@financas/app-data/auth/domain/authStep.ts'
import {
  SIGN_OUT_EVERYWHERE_FAILED,
  type AuthErrorCode,
} from '@financas/app-data/auth/domain/errors.ts'
import { useAuth } from '@financas/app-data/auth/session/useAuth.ts'
import { RecoveryCodesError } from '../auth/ui/RecoveryCodesError.tsx'
import { NewPasswordForm } from '../auth/ui/NewPasswordForm.tsx'
import {
  formatDate,
  formatDateTime,
  SECURITY_EVENT_LABELS,
} from '@financas/app-data/settings/format.ts'
import { SettingsItem, SettingsSection } from './SettingsSection.tsx'

export function SecuritySection() {
  const { gateway, session, showRecoveryCodes, signOut } = useAuth()
  const [events, setEvents] = useState<SecurityEvent[] | 'error' | null>(null)
  const [codesError, setCodesError] = useState<AuthErrorCode | null>(null)
  const [generating, setGenerating] = useState(false)
  const [leaving, setLeaving] = useState(false)
  const [stayed, setStayed] = useState(false)
  const [passwordChanged, setPasswordChanged] = useState(false)

  useEffect(() => {
    void gateway.listSecurityEvents().then((result) => {
      setEvents(result.ok ? result.value : 'error')
    })
  }, [gateway])

  const factor = session?.verifiedFactors[0]
  const remaining = session?.recoveryCodesRemaining ?? null

  return (
    <SettingsSection
      id="seguranca"
      title="Segurança"
      description="Senha, 2FA e onde sua conta está aberta."
    >
      <SettingsItem title="2FA (app autenticador)">
        <p className="text-sm">
          {factor !== undefined ? `Ativo desde ${formatDate(factor.createdAt)}.` : 'Não ativo.'} Sem
          ele, os seus dados não abrem.
        </p>
      </SettingsItem>

      <SettingsItem title="Códigos de recuperação">
        <p className="text-sm">
          {remaining === null ? '…' : `${remaining} de 10 códigos ainda valem.`} Gerar novos
          invalida os antigos.
        </p>
        <RecoveryCodesError code={codesError} replacing />
        <div>
          <Button
            variant="outline"
            disabled={generating}
            onClick={() => {
              setGenerating(true)
              setCodesError(null)
              void gateway.regenerateRecoveryCodes().then((result) => {
                setGenerating(false)
                if (result.ok) showRecoveryCodes(result.value, PATHS.settings)
                else setCodesError(result.error)
              })
            }}
          >
            {generating ? 'Gerando…' : 'Gerar novos códigos'}
          </Button>
        </div>
      </SettingsItem>

      <SettingsItem title="Trocar a senha">
        {passwordChanged && <Alert>Senha trocada. Mandamos um aviso para o seu e-mail.</Alert>}
        <NewPasswordForm
          submitLabel="Trocar senha"
          onSubmit={async (password) => {
            setPasswordChanged(false)
            const result = await gateway.updatePassword(password)
            if (result.ok) setPasswordChanged(true)
            return result
          }}
        />
      </SettingsItem>

      <SettingsItem title="Sessões">
        <p className="text-sm">
          Esqueceu a conta aberta em outro aparelho? Saia de todos de uma vez.
        </p>
        {stayed && <Alert variant="destructive">{SIGN_OUT_EVERYWHERE_FAILED}</Alert>}
        <div>
          <Button
            variant="outline"
            disabled={leaving}
            onClick={() => {
              setLeaving(true)
              setStayed(false)
              void signOut('global', 'signed_out_everywhere').then((result) => {
                setLeaving(false)
                setStayed(!result.ok)
              })
            }}
          >
            {leaving ? 'Saindo…' : 'Sair de todos os aparelhos'}
          </Button>
        </div>
      </SettingsItem>

      <SettingsItem title="Histórico de segurança">
        {events === null ? (
          <p className="text-sm text-muted-foreground" role="status">
            Carregando…
          </p>
        ) : events === 'error' ? (
          <p className="text-sm text-muted-foreground">
            Não deu para carregar o histórico agora. Abra esta tela de novo em instantes.
          </p>
        ) : events.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nada registrado ainda.</p>
        ) : (
          <ul className="flex flex-col divide-y text-sm">
            {events.map((e) => (
              <li key={e.id} className="flex justify-between gap-4 py-2">
                <span>{SECURITY_EVENT_LABELS[e.event] ?? 'Outra mudança na conta'}</span>
                <time
                  className="shrink-0 text-muted-foreground tabular-nums"
                  dateTime={e.createdAt}
                >
                  {formatDateTime(e.createdAt)}
                </time>
              </li>
            ))}
          </ul>
        )}
      </SettingsItem>
    </SettingsSection>
  )
}
