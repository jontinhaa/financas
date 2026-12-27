/**
 * Aba Painéis (plano dos painéis, brief 4.4; ADR 0036): o seletor de período
 * no topo, as seções na ordem do catálogo (o período escolhido, Saldos,
 * Padrões, Histórico) e um cartão de entrada para a Retrospectiva. Os números
 * vêm do core, a partir da entrada que useInsightsInput monta uma vez.
 *
 * Link direto: /paineis?g=<id>&periodo=<semana|mes|ano|tudo> rola até o
 * cartão, leva o foco ao título e marca o cartão por 1,5 s.
 */
import { toLocalDate, type CatalogEntry, type InsightsInput } from '@financas/core'
import { Sparkles } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router'

import { Alert } from '../../../components/ui/alert.tsx'
import { Button } from '../../../components/ui/button.tsx'
import { Card } from '../../../components/ui/card.tsx'
import { prefersReducedMotion } from '../../../lib/motion.ts'
import { PATHS } from '@financas/app-data/auth/domain/authStep.ts'
import { LedgerGate } from '../../ledger/ui/LedgerGate.tsx'
import { PageHeader } from '../../ledger/ui/PageHeader.tsx'
import { presetFromParam, type PeriodParam } from '@financas/app-data/insights/domain/links.ts'
import { useInsightsInput } from '../session/useInsightsInput.ts'
import { PanelCard, PanelSkeleton } from './PanelCard.tsx'
import { HIGHLIGHT_MS, PANEL_ENTRIES } from './panelEntries.ts'
import { PANEL_COMPONENTS } from './panelRegistry.ts'
import { PanelSettings } from './PanelSettings.tsx'
import type { PanelContext } from './panelTypes.ts'
import { categoryColors, periodLabel, periodOf, type PanelPeriodChoice } from './panelView.ts'
import { PeriodPicker } from './PeriodPicker.tsx'

const PARAM_OF = {
  week: 'semana',
  month: 'mes',
  year: 'ano',
  all: 'tudo',
} as const satisfies Record<Exclude<PanelPeriodChoice['preset'], 'custom'>, PeriodParam>

type SectionId = 'mes' | 'saldos' | 'padroes' | 'historico'
const SECTIONS: readonly SectionId[] = ['mes', 'saldos', 'padroes', 'historico']
const SECTION_TITLES: Record<Exclude<SectionId, 'mes'>, string> = {
  saldos: 'Saldos',
  padroes: 'Padrões',
  historico: 'Histórico',
}

export function PanelsPage() {
  return (
    <LedgerGate>
      <Panels />
    </LedgerGate>
  )
}

function Panels() {
  const [params, setParams] = useSearchParams()
  const [custom, setCustom] = useState<PanelPeriodChoice | null>(null)
  // Tentar de novo monta a carga do zero (a leitura que falhou não fica guardada).
  const [attempt, setAttempt] = useState(0)
  const today = toLocalDate(new Date())
  const choice: PanelPeriodChoice = custom ?? {
    preset: presetFromParam(params.get('periodo')) ?? 'month',
  }

  function changePeriod(next: PanelPeriodChoice) {
    if (next.preset === 'custom') {
      setCustom(next)
      setParams({}, { replace: true })
      return
    }
    setCustom(null)
    setParams({ periodo: PARAM_OF[next.preset] }, { replace: true })
  }

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-col gap-5">
        <PageHeader title="Painéis" description="Para onde vai o seu dinheiro, em números." />
        <PeriodPicker choice={choice} today={today} onChange={changePeriod} />
      </div>
      <PanelsBody
        key={attempt}
        choice={choice}
        target={params.get('g')}
        onRetry={() => {
          setAttempt((n) => n + 1)
        }}
      />
    </div>
  )
}

function PanelsBody({
  choice,
  target,
  onRetry,
}: {
  choice: PanelPeriodChoice
  target: string | null
  onRetry: () => void
}) {
  const state = useInsightsInput()
  const input = state.status === 'ready' ? state.input : null
  const highlighted = useDeepLink(target, input !== null)

  if (state.status === 'error') {
    return (
      <div className="flex flex-col items-start gap-3">
        <Alert variant="destructive">
          Não deu para carregar os painéis. Confira a internet e tente de novo.
        </Alert>
        <Button variant="outline" onClick={onRetry}>
          Tentar de novo
        </Button>
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-10" aria-busy={input === null}>
      {input === null && (
        <p role="status" className="sr-only">
          Carregando os painéis…
        </p>
      )}
      {SECTIONS.map((section) => (
        <PanelSection
          key={section}
          title={section === 'mes' ? periodLabel(choice) : SECTION_TITLES[section]}
          entries={PANEL_ENTRIES.filter((e) => e.section === section)}
          input={input}
          choice={choice}
          highlighted={highlighted}
        />
      ))}
      <WrappedEntry />
      {input !== null && <PanelSettings input={input} />}
    </div>
  )
}

function PanelSection({
  title,
  entries,
  input,
  choice,
  highlighted,
}: {
  title: string
  entries: readonly CatalogEntry[]
  input: InsightsInput | null
  choice: PanelPeriodChoice
  highlighted: string | null
}) {
  const colors = useMemo(() => (input === null ? null : categoryColors(input)), [input])
  const ctx = useMemo<PanelContext | null>(() => {
    if (input === null || colors === null) return null
    return { input, period: periodOf(choice, input), choice, colors }
  }, [input, choice, colors])

  return (
    <section aria-label={title} className="flex flex-col gap-4">
      <h2 className="text-xl font-semibold tracking-tight">{title}</h2>
      <div className="grid gap-4 md:grid-cols-2">
        {entries.map((entry) => {
          const panel = PANEL_COMPONENTS[entry.id]
          if (panel === undefined) return null
          const { Component } = panel
          const context =
            ctx === null
              ? ''
              : panel.context !== undefined
                ? panel.context(ctx)
                : periodLabel(choice)
          return (
            <PanelCard
              key={entry.id}
              id={entry.id}
              title={entry.title}
              context={context}
              wide={panel.wide === true}
              highlighted={highlighted === entry.id}
            >
              {ctx === null ? <PanelSkeleton /> : <Component ctx={ctx} />}
            </PanelCard>
          )
        })}
      </div>
    </section>
  )
}

function WrappedEntry() {
  return (
    <Card className="flex flex-col gap-4 overflow-hidden p-5 md:flex-row md:items-center md:justify-between md:p-6">
      <div className="flex items-start gap-4">
        <span
          aria-hidden
          className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-secondary"
        >
          <Sparkles className="size-5" />
        </span>
        <div className="flex flex-col gap-1">
          <h2 className="text-base font-semibold tracking-tight">Retrospectiva</h2>
          <p className="text-sm text-muted-foreground">
            O seu ano em telas, do total gasto ao lugar mais visitado. Dá para salvar o resumo como
            imagem.
          </p>
        </div>
      </div>
      <Button asChild variant="secondary" className="shrink-0">
        <Link to={PATHS.wrapped}>Ver a retrospectiva</Link>
      </Button>
    </Card>
  )
}

/**
 * Leva até o cartão do link direto, uma vez por alvo, depois que os números
 * chegaram (antes disso o cartão ainda muda de altura). Devolve o id marcado.
 */
function useDeepLink(target: string | null, ready: boolean): string | null {
  const [highlighted, setHighlighted] = useState<string | null>(null)
  const done = useRef<string | null>(null)

  useEffect(() => {
    if (!ready || target === null || done.current === target) return
    if (!PANEL_ENTRIES.some((e) => e.id === target)) return
    const card = document.getElementById(`g-${target}`)
    const title = document.getElementById(`g-${target}-titulo`)
    if (card === null || title === null) return
    card.scrollIntoView({ block: 'start', behavior: prefersReducedMotion() ? 'auto' : 'smooth' })
    title.focus({ preventScroll: true })
    // A marca entra logo depois da rolagem; se o efeito for desfeito antes
    // (o React refaz efeitos em desenvolvimento), a próxima rodada marca.
    const timer = window.setTimeout(() => {
      done.current = target
      setHighlighted(target)
    }, 0)
    return () => {
      window.clearTimeout(timer)
    }
  }, [target, ready])

  useEffect(() => {
    if (highlighted === null) return
    const timer = window.setTimeout(() => {
      setHighlighted(null)
    }, HIGHLIGHT_MS)
    return () => {
      window.clearTimeout(timer)
    }
  }, [highlighted])

  return highlighted
}
