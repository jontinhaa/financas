import { useAuth } from '@financas/app-data/auth/session/useAuth.ts'

import { AuthScreen } from '../features/auth/AuthScreen.tsx'
import { NewPasswordForm } from '../features/auth/NewPasswordForm.tsx'
import { LeaveAccount } from '../features/sync/LeaveAccount.tsx'

export default function ResetPasswordScreen() {
  const { gateway, finishPasswordRecovery, refresh } = useAuth()
  return (
    <AuthScreen
      title="Senha nova"
      description="Escolha a senha nova da sua conta."
      footer={<LeaveAccount />}
    >
      <NewPasswordForm
        submitLabel="Salvar a senha nova"
        onSubmit={async (password) => {
          const result = await gateway.updatePassword(password)
          if (result.ok) {
            finishPasswordRecovery()
            await refresh()
          }
          return result
        }}
      />
    </AuthScreen>
  )
}
