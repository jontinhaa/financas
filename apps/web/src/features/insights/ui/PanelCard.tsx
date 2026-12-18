import { Component, Suspense, type ReactNode } from 'react'

import { Button } from '../../../components/ui/button.tsx'
import { Card } from '../../../components/ui/card.tsx'
import { cn } from '../../../lib/utils.ts'

/**
 * Moldura de cada cartão dos painéis (ADR 0036). A âncora g-<id> é o destino
 * do link direto; o título recebe o foco (tabIndex -1) e dá nome à região.
 * Cada cartão tem a própria barreira de erro: um cálculo que quebra mostra
 * "Tentar de novo" só nele, e os outros seguem na tela.
 */
export function PanelCard({
  id,
  title,
  context,
  wide = false,
  highlighted = false,
  children,
}: {
  id: string
  title: string
  context: string
  wide?: boolean
  highlighted?: boolean
  children: ReactNode
}) {
  const titleId = `g-${id}-titulo`
  return (
    <Card
      id={`g-${id}`}
      aria-labelledby={titleId}
      data-highlighted={highlighted ? '' : undefined}
      className={cn(
        'flex scroll-mt-24 flex-col gap-4 p-5 md:p-6',
        // A marca do link direto aparece e some sem animação; com movimento
        // liberado, ela some devagar.
        'motion-safe:transition-shadow motion-safe:duration-700',
        highlighted && 'ring-2 ring-ring ring-offset-2 ring-offset-background',
        wide && 'md:col-span-2',
      )}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h3
          id={titleId}
          tabIndex={-1}
          className="rounded-sm text-base font-semibold tracking-tight outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {title}
        </h3>
        <p className="text-xs text-muted-foreground">{context}</p>
      </div>
      <PanelBoundary>
        <Suspense fallback={<ChartSkeleton />}>{children}</Suspense>
      </PanelBoundary>
    </Card>
  )
}

class PanelBoundary extends Component<
  { children: ReactNode },
  { failed: boolean; attempt: number }
> {
  override state = { failed: false, attempt: 0 }

  // Sem componentDidCatch: nada de log, o erro pode trazer nome de lugar ou
  // valor (regra do AGENTS.md).
  static getDerivedStateFromError(): Partial<{ failed: boolean }> {
    return { failed: true }
  }

  override render() {
    if (this.state.failed) {
      return (
        <div className="flex flex-col items-start gap-3">
          <p className="text-sm text-muted-foreground">Não deu para montar este cartão.</p>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              this.setState((s) => ({ failed: false, attempt: s.attempt + 1 }))
            }}
          >
            Tentar de novo
          </Button>
        </div>
      )
    }
    return <div key={this.state.attempt}>{this.props.children}</div>
  }
}

/** O número principal do cartão, grande e com algarismos de mesma largura. */
export function Figure({ value, caption }: { value: string; caption?: string }) {
  return (
    <div className="flex flex-col gap-0.5">
      <p className="text-3xl font-semibold tracking-tight tabular-nums md:text-4xl">{value}</p>
      {caption !== undefined && <p className="text-sm text-muted-foreground">{caption}</p>}
    </div>
  )
}

/** A frase que diz os mesmos números do gráfico, para quem não enxerga o desenho. */
export function Sentence({ children }: { children: ReactNode }) {
  return <p className="text-sm leading-relaxed text-muted-foreground">{children}</p>
}

export function PanelEmpty({ reason }: { reason: string }) {
  return (
    <div className="flex flex-col gap-1 py-2">
      <p className="text-sm font-medium">Ainda não tem dado suficiente.</p>
      <p className="text-sm text-muted-foreground">{reason}</p>
    </div>
  )
}

export function PanelSkeleton() {
  return (
    <div aria-hidden className="flex flex-col gap-3">
      <div className="h-9 w-40 rounded-md bg-muted motion-safe:animate-pulse" />
      <div className="h-24 w-full rounded-md bg-muted motion-safe:animate-pulse" />
    </div>
  )
}

export function ChartSkeleton() {
  return <div aria-hidden className="h-40 w-full rounded-md bg-muted motion-safe:animate-pulse" />
}

export interface BarItem {
  key: string
  label: string
  value: string
  /** 0 a 1, o tamanho da barra. */
  fraction: number
  color?: string
  note?: string
}

/**
 * Lista com barra: o nome e o valor são texto de verdade (o leitor de tela lê
 * a lista); a barra é só desenho. Barra fina, ponta arredondada, cor da
 * categoria quando tem, senão o cinza do gráfico.
 */
export function BarList({ items, label }: { items: readonly BarItem[]; label: string }) {
  return (
    <ul aria-label={label} className="flex flex-col gap-3">
      {items.map((item) => (
        <li key={item.key} className="flex flex-col gap-1.5">
          <div className="flex items-baseline justify-between gap-3 text-sm">
            <span className="flex min-w-0 items-center gap-2">
              {item.color !== undefined && (
                <span
                  aria-hidden
                  className="size-2.5 shrink-0 rounded-full"
                  style={{ background: item.color }}
                />
              )}
              <span className="truncate">{item.label}</span>
            </span>
            <span className="shrink-0 tabular-nums">{item.value}</span>
          </div>
          <div aria-hidden className="h-1.5 w-full rounded-full bg-muted">
            <div
              className="h-full rounded-full"
              style={{
                width: `${String(Math.max(Math.min(item.fraction, 1), 0) * 100)}%`,
                background: item.color ?? 'var(--chart-1)',
              }}
            />
          </div>
          {item.note !== undefined && (
            <span className="text-xs text-muted-foreground">{item.note}</span>
          )}
        </li>
      ))}
    </ul>
  )
}

/** Dois ou três números lado a lado (entrou, saiu, sobrou). */
export function Stats({
  items,
}: {
  items: readonly { label: string; value: string; tone?: 'income' | 'expense' }[]
}) {
  return (
    <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
      {items.map((item) => (
        <div key={item.label} className="flex flex-col gap-0.5 rounded-xl bg-muted/60 px-3 py-2.5">
          <dt className="text-xs text-muted-foreground">{item.label}</dt>
          <dd
            className={cn(
              'text-base font-semibold tabular-nums',
              item.tone === 'income' && 'text-income',
              item.tone === 'expense' && 'text-expense',
            )}
          >
            {item.value}
          </dd>
        </div>
      ))}
    </dl>
  )
}
