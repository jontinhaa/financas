import { Dialog } from 'radix-ui'

import { cn } from '../../../lib/utils.ts'
import { FINANCIN_NAME } from '@financas/app-data/financin/domain/texts.ts'
import { FinancinAvatar } from './FinancinAvatar.tsx'
import { FinancinChat } from './FinancinChat.tsx'

/**
 * Botão flutuante do Financin (ADR 0021), como o assistente dos apps de banco.
 * No celular fica em cima do botão "Lançar"; no PC, no canto de baixo, porque
 * lá o "Lançar" fica no cabeçalho. Some nos formulários, junto com o "Lançar"
 * (AppShell): um lançamento feito no chat relê a tela de trás.
 */
export function FinancinLauncher() {
  return (
    <Dialog.Root>
      <Dialog.Trigger
        aria-label={`Conversar com o ${FINANCIN_NAME}`}
        className={cn(
          'fixed right-4 z-20 grid size-14 place-items-center rounded-full border border-border-strong bg-secondary shadow-lg shadow-black/60 transition-transform',
          '[@media(hover:hover)_and_(pointer:fine)]:hover:scale-105 active:scale-95',
          'bottom-[calc(8.25rem+env(safe-area-inset-bottom))] md:right-6 md:bottom-6',
        )}
      >
        <FinancinAvatar className="size-12" />
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-foreground/20 max-md:hidden" />
        <FinancinChat />
      </Dialog.Portal>
    </Dialog.Root>
  )
}
