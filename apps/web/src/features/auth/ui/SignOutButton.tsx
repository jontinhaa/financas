import { Button } from '../../../components/ui/button.tsx'
import { useAuth } from '@financas/app-data/auth/session/useAuth.ts'

export function SignOutButton({ label = 'Sair' }: { label?: string }) {
  const { signOut } = useAuth()
  return (
    <Button
      variant="link"
      className="h-auto p-0"
      onClick={() => {
        void signOut('local')
      }}
    >
      {label}
    </Button>
  )
}
