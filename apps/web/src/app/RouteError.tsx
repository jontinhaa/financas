import { Button } from '../components/ui/button.tsx'

/**
 * Falha inesperada ao montar uma tela. Não mostra o erro (pode trazer dado
 * da pessoa); só o próximo passo. Recarregar busca tudo de novo.
 */
export function RouteError() {
  return (
    <div
      className="flex min-h-dvh flex-col items-center justify-center gap-4 px-4 text-center"
      role="alert"
    >
      <p className="font-medium">Algo deu errado nesta tela.</p>
      <p className="text-sm text-muted-foreground">
        Recarregue a página. Se continuar, volte para o início.
      </p>
      <div className="flex gap-2">
        <Button
          onClick={() => {
            window.location.reload()
          }}
        >
          Recarregar
        </Button>
        <Button asChild variant="outline">
          <a href="/">Ir para o início</a>
        </Button>
      </div>
    </div>
  )
}
