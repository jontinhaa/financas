import { useState } from 'react'

import { Alert } from '../../components/ui/alert.tsx'
import { SHARE_TEXTS } from '@financas/app-data/assistant/domain/texts.ts'
import { readPendingShare } from './pendingShare.ts'

/**
 * Nas telas de login (fatia 13b): avisa que há um texto compartilhado
 * esperando. Ele só vira prévia no Início, depois do 2FA.
 */
export function SharedNotice({ step }: { step: 'sign_in' | 'mfa' }) {
  const [pending] = useState(readPendingShare)
  if (pending.state === 'none') return null
  if (pending.state === 'expired') return <Alert>{SHARE_TEXTS.expired}</Alert>
  return (
    <Alert>
      <p className="font-medium">{SHARE_TEXTS.signInTitle}</p>
      <p>{step === 'sign_in' ? SHARE_TEXTS.signIn : SHARE_TEXTS.mfa}</p>
    </Alert>
  )
}
