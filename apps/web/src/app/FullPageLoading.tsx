/** Espera de tela cheia: sessão carregando ou primeira tela sob demanda chegando. */
export function FullPageLoading() {
  return (
    <div className="flex min-h-dvh items-center justify-center" role="status">
      <span className="text-sm text-muted-foreground">Carregando…</span>
    </div>
  )
}
