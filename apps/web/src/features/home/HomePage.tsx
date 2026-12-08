import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '../../components/ui/card.tsx'
import { useAuth } from '../auth/session/useAuth.ts'

/** Tela inicial provisória: a fila de revisão e o painel chegam nas fatias 3 a 6. */
export function HomePage() {
  const { session } = useAuth()
  return (
    <Card>
      <CardHeader>
        <CardTitle>Tudo pronto por aqui</CardTitle>
        <CardDescription>
          Conta protegida com senha e 2FA{session?.email ? ` (${session.email})` : ''}.
        </CardDescription>
      </CardHeader>
      <CardContent className="text-sm">
        Contas, categorias e lançamentos chegam na próxima etapa. Enquanto isso, dê uma olhada em
        Configurações: lá ficam o 2FA, os códigos de recuperação e os seus dados.
      </CardContent>
    </Card>
  )
}
