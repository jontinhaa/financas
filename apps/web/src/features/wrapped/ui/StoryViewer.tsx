/**
 * As telas da retrospectiva como stories (ADR 0036): tela cheia num diálogo
 * modal (o foco fica preso dentro e volta ao fechar), barra de progresso no
 * topo, toque à direita avança e à esquerda volta, arrastar para os lados
 * também passa, as setas do teclado passam e Esc fecha. Não avança sozinho:
 * cada tela fica até a pessoa passar. Com "reduzir movimento" ligado, a
 * troca de tela não anima.
 */
import type { Period, WrappedScreen } from '@financas/core'
import { X } from 'lucide-react'
import { Dialog } from 'radix-ui'
import { useEffect, useRef, type KeyboardEvent, type PointerEvent } from 'react'

import { Button } from '../../../components/ui/button.tsx'
import { cn } from '../../../lib/utils.ts'
import { SCREEN_ACCENT } from '../domain/wrappedView.ts'
import { ScreenContent } from './WrappedScreens.tsx'

/** Arrasto mínimo, em px, para contar como passar de tela. */
export const SWIPE_PX = 50

export function StoryViewer({
  screens,
  index,
  title,
  period,
  onIndexChange,
  onDismissRecord,
  onClose,
}: {
  screens: readonly WrappedScreen[]
  index: number
  title: string
  period: Period
  onIndexChange: (index: number) => void
  onDismissRecord: () => void
  onClose: () => void
}) {
  const start = useRef<{ x: number; y: number } | null>(null)
  const content = useRef<HTMLDivElement>(null)
  // Um arrasto não pode virar também um toque na área de passar.
  const swiped = useRef(false)
  const screen = screens[index]
  const hasPrevious = index > 0
  const hasNext = index < screens.length - 1

  // Quando o botão com foco some (Revelar, Fechar do recorde) ou a tela
  // muda, o foco não pode cair fora do diálogo.
  useEffect(() => {
    const active = document.activeElement
    if (active === null || active === document.body) content.current?.focus()
  }, [index, screens.length])

  function go(next: number) {
    if (next >= 0 && next < screens.length) onIndexChange(next)
  }

  function onKeyDown(event: KeyboardEvent) {
    if (event.key === 'ArrowRight') {
      event.preventDefault()
      go(index + 1)
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault()
      go(index - 1)
    }
  }

  function onPointerDown(event: PointerEvent) {
    start.current = { x: event.clientX, y: event.clientY }
    swiped.current = false
  }

  function onPointerUp(event: PointerEvent) {
    const from = start.current
    start.current = null
    if (from === null) return
    const dx = event.clientX - from.x
    const dy = event.clientY - from.y
    if (Math.abs(dx) < SWIPE_PX || Math.abs(dx) < Math.abs(dy)) return
    swiped.current = true
    go(dx < 0 ? index + 1 : index - 1)
  }

  function tap(next: number) {
    if (swiped.current) {
      swiped.current = false
      return
    }
    go(next)
  }

  if (screen === undefined) return null
  const accent = SCREEN_ACCENT[screen.id]

  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
    >
      <Dialog.Portal>
        <Dialog.Content
          ref={content}
          aria-describedby={undefined}
          onKeyDown={onKeyDown}
          onPointerDown={onPointerDown}
          onPointerUp={onPointerUp}
          onPointerCancel={() => {
            start.current = null
          }}
          className="fixed inset-0 z-50 flex touch-pan-y flex-col overflow-hidden bg-background text-foreground outline-none select-none"
          style={{
            backgroundImage: `radial-gradient(120% 70% at 20% 30%, color-mix(in oklab, ${accent} 28%, transparent), transparent 70%)`,
          }}
        >
          <Dialog.Title className="sr-only">{title}</Dialog.Title>
          <div className="mx-auto flex w-full max-w-lg flex-col gap-3 px-4 pt-[max(env(safe-area-inset-top),1rem)]">
            <div className="flex gap-1" aria-hidden="true">
              {screens.map((s, i) => (
                <span
                  key={s.id}
                  className={cn(
                    'h-1 flex-1 rounded-full',
                    i <= index ? 'bg-foreground' : 'bg-foreground/25',
                  )}
                />
              ))}
            </div>
            <div className="flex items-center justify-between">
              <p className="text-sm font-medium text-muted-foreground">{title}</p>
              <Dialog.Close asChild>
                <Button variant="ghost" size="icon" aria-label="Fechar a retrospectiva">
                  <X aria-hidden="true" />
                </Button>
              </Dialog.Close>
            </div>
          </div>
          <div className="relative mx-auto flex w-full max-w-lg flex-1">
            <button
              type="button"
              aria-label="Tela anterior"
              aria-disabled={!hasPrevious}
              onClick={() => {
                tap(index - 1)
              }}
              className="absolute inset-y-0 left-0 w-1/3 cursor-default rounded-2xl outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
            />
            <button
              type="button"
              aria-label="Próxima tela"
              aria-disabled={!hasNext}
              onClick={() => {
                tap(index + 1)
              }}
              className="absolute inset-y-0 right-0 w-2/3 cursor-default rounded-2xl outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
            />
            {/* Região viva estável: o leitor de tela lê a posição e a tela nova a cada troca. */}
            <div
              aria-live="polite"
              aria-atomic="true"
              className="pointer-events-none relative flex w-full"
            >
              <div
                key={screen.id}
                className="flex w-full flex-col justify-center gap-5 px-6 pb-[max(env(safe-area-inset-bottom),2rem)] motion-safe:animate-story-in"
              >
                <p className="sr-only">
                  Tela {index + 1} de {screens.length}.
                </p>
                <ScreenContent
                  screen={screen}
                  title={title}
                  period={period}
                  onDismissRecord={onDismissRecord}
                />
              </div>
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
