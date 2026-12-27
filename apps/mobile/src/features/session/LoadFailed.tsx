import { useAuth } from '@financas/app-data/auth/session/useAuth.ts'

import { Button } from '../../ui/blocks.tsx'
import { Message } from './Message.tsx'
import { LeaveAccount } from '../sync/LeaveAccount.tsx'

export function LoadFailed() {
  const { refresh } = useAuth()
  return (
    <Message
      title="Sem resposta do servidor"
      text="Não consegui conferir a sua conta agora. Veja se a internet está ligada e tente de novo."
    >
      <Button title="Tentar de novo" onPress={() => void refresh()} />
      <LeaveAccount />
    </Message>
  )
}
