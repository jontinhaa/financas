import { useRegisterSW } from 'virtual:pwa-register/react'

import { Button } from '../../components/ui/button.tsx'

/**
 * Registra o service worker e avisa quando sai versão nova. A troca só
 * acontece quando a pessoa pede: atualizar no meio de um lançamento perderia
 * o que estava sendo digitado.
 */
export function UpdatePrompt() {
  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW()

  if (!needRefresh) return null

  return (
    <div
      role="status"
      className="fixed inset-x-4 top-4 z-30 mx-auto flex max-w-md flex-wrap items-center gap-3 rounded-xl border bg-card p-4 text-sm text-card-foreground shadow-lg"
    >
      <p className="mr-auto">Saiu uma versão nova do app.</p>
      <Button
        size="sm"
        variant="ghost"
        onClick={() => {
          setNeedRefresh(false)
        }}
      >
        Depois
      </Button>
      <Button
        size="sm"
        onClick={() => {
          void updateServiceWorker(true)
        }}
      >
        Atualizar
      </Button>
    </div>
  )
}
