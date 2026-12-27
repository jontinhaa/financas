import { Search } from 'lucide-react'
import { Dialog } from 'radix-ui'
import { useState } from 'react'

import { Button } from '../../../components/ui/button.tsx'
import type { LensCache } from '@financas/app-data/lens/session/useLens.ts'
import { LENS_TEXTS } from '@financas/app-data/lens/domain/texts.ts'
import { LensDialog } from './LensDialog.tsx'

/**
 * A lupa no cabeçalho (ADR 0037). Abre um diálogo em tela cheia no celular e
 * como painel no computador, no estilo do Spotlight. As respostas da IA ficam
 * guardadas aqui, que vive enquanto o app está aberto.
 */
export function LensButton() {
  const [cache] = useState<LensCache>(() => new Map())
  const [open, setOpen] = useState(false)

  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger asChild>
        <Button variant="ghost" size="icon" aria-label={LENS_TEXTS.open}>
          <Search aria-hidden className="size-5" />
        </Button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-background/70 backdrop-blur-sm max-md:hidden" />
        <LensDialog
          cache={cache}
          onNavigate={() => {
            setOpen(false)
          }}
        />
      </Dialog.Portal>
    </Dialog.Root>
  )
}
