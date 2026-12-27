import { useAuth } from '@financas/app-data/auth/session/useAuth.ts'
import { AuthLayout } from './AuthLayout.tsx'
import { NewPasswordForm } from './NewPasswordForm.tsx'

export function ResetPasswordPage() {
  const { gateway, finishPasswordRecovery, refresh } = useAuth()
  return (
    <AuthLayout title="Senha nova" description="Escolha a senha nova da sua conta.">
      <NewPasswordForm
        submitLabel="Salvar senha nova"
        onSubmit={async (password) => {
          const result = await gateway.updatePassword(password)
          if (result.ok) {
            finishPasswordRecovery()
            await refresh()
          }
          return result
        }}
      />
    </AuthLayout>
  )
}
