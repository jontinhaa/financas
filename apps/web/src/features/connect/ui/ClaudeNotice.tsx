import { useState } from 'react'

import { Alert } from '../../../components/ui/alert.tsx'
import { readPendingConsent } from '../pendingConsent.ts'
import { CLAUDE_NOTICE } from '@financas/app-data/connect/texts.ts'

/**
 * Nas telas de entrada (fatia 19): avisa que o Claude espera a aprovação.
 * Ela só aparece depois do 2FA (e do aceite da política, se mudou).
 */
export function ClaudeNotice({ step }: { step: 'sign_in' | 'mfa' | 'policy' }) {
  const [pending] = useState(readPendingConsent)
  if (pending.state === 'none') return null
  if (pending.state === 'expired') return <Alert>{CLAUDE_NOTICE.expired}</Alert>
  return (
    <Alert>
      <p className="font-medium">{CLAUDE_NOTICE.title}</p>
      <p>
        {step === 'sign_in'
          ? CLAUDE_NOTICE.signIn
          : step === 'mfa'
            ? CLAUDE_NOTICE.mfa
            : CLAUDE_NOTICE.policy}
      </p>
    </Alert>
  )
}
