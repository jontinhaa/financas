/**
 * Retrospectiva (plano dos painéis, brief 4.4; ADR 0036). Começa com a
 * escolha do período (o padrão é o ano corrente) e abre as telas como
 * stories. Os números vêm de wrapped() no core.
 *
 * Link direto: /retrospectiva?tela=<id>&de=AAAA-MM-DD&ate=AAAA-MM-DD abre
 * as telas já na tela pedida; sem tela (ou com tela=retrospectiva), mostra
 * a escolha do período.
 */
import {
  isLocalDate,
  toLocalDate,
  wrapped,
  WRAPPED_SCREEN_IDS,
  type LocalDate,
  type WrappedScreen,
  type WrappedScreenId,
} from '@financas/core'
import { ArrowLeft, Play } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router'

import { Alert } from '../../../components/ui/alert.tsx'
import { Button } from '../../../components/ui/button.tsx'
import { Card } from '../../../components/ui/card.tsx'
import { PATHS } from '@financas/app-data/auth/domain/authStep.ts'
import { useInsightsInput } from '../../insights/session/useInsightsInput.ts'
import { periodOf, type PanelPeriodChoice } from '../../insights/ui/panelView.ts'
import { PeriodPicker, type PeriodMode } from '../../insights/ui/PeriodPicker.tsx'
import { LedgerGate } from '../../ledger/ui/LedgerGate.tsx'
import { PageHeader } from '../../ledger/ui/PageHeader.tsx'
import { periodRange, wrappedTitle } from '../domain/wrappedView.ts'
import { markRecordSeen, recordKey, wasRecordSeen } from '../session/recordSeen.ts'
import { StoryViewer } from './StoryViewer.tsx'

const WRAPPED_MODES: readonly PeriodMode[] = ['month', 'year', 'all', 'custom']

function isScreenId(value: string | null): value is WrappedScreenId {
  return (WRAPPED_SCREEN_IDS as readonly (string | null)[]).includes(value)
}

/** O período do link (?de=&ate=), se for válido; senão, o ano corrente. */
function choiceFromParams(params: URLSearchParams, today: LocalDate): PanelPeriodChoice {
  const from = params.get('de')
  const to = params.get('ate')
  if (
    from !== null &&
    to !== null &&
    isLocalDate(from) &&
    isLocalDate(to) &&
    from <= to &&
    to <= today
  ) {
    return { preset: 'custom', from, to }
  }
  return { preset: 'year' }
}

function unseen(screen: WrappedScreen): boolean {
  return (
    screen.id !== 'retro-recorde' || !wasRecordSeen(recordKey(screen.record, screen.achievedOn))
  )
}

export function WrappedPage() {
  return (
    <LedgerGate>
      <Wrapped />
    </LedgerGate>
  )
}

function Wrapped() {
  const [params, setParams] = useSearchParams()
  const today = toLocalDate(new Date())
  const [choice, setChoice] = useState<PanelPeriodChoice>(() => choiceFromParams(params, today))
  const requested = params.get('tela')
  const [playing, setPlaying] = useState<WrappedScreenId | 'start' | null>(
    isScreenId(requested) ? requested : null,
  )
  const [attempt, setAttempt] = useState(0)

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Retrospectiva"
        description="O seu período em poucas telas, uma de cada vez."
        action={
          <Button asChild variant="ghost">
            <Link to={PATHS.panels}>
              <ArrowLeft aria-hidden="true" />
              Painéis
            </Link>
          </Button>
        }
      />
      <WrappedBody
        key={attempt}
        choice={choice}
        today={today}
        playing={playing}
        onChoice={setChoice}
        onPlay={setPlaying}
        onClose={() => {
          setPlaying(null)
          if (params.has('tela')) setParams({}, { replace: true })
        }}
        onRetry={() => {
          setAttempt((n) => n + 1)
        }}
      />
    </div>
  )
}

function WrappedBody({
  choice,
  today,
  playing,
  onChoice,
  onPlay,
  onClose,
  onRetry,
}: {
  choice: PanelPeriodChoice
  today: LocalDate
  playing: WrappedScreenId | 'start' | null
  onChoice: (choice: PanelPeriodChoice) => void
  onPlay: (start: WrappedScreenId | 'start') => void
  onClose: () => void
  onRetry: () => void
}) {
  const data = useInsightsInput()
  const [, setDismissed] = useState(0)
  const [index, setIndex] = useState<number | null>(null)

  const result = useMemo(() => {
    if (data.status !== 'ready') return null
    const period = periodOf(choice, data.input)
    return { period, screens: wrapped(data.input, period).screens }
  }, [data, choice])
  // Uma tela de recorde fechada sai na hora (e não volta nas próximas vezes):
  // gravar a chave e mudar este número refaz o filtro.
  const screens = result === null ? [] : result.screens.filter(unseen)

  if (data.status === 'error') {
    return (
      <Alert variant="destructive" className="flex flex-col items-start gap-3">
        <p>Não deu para carregar a retrospectiva. Confira a internet e tente de novo.</p>
        <Button variant="outline" onClick={onRetry}>
          Tentar de novo
        </Button>
      </Alert>
    )
  }

  if (result === null) {
    return (
      <Card className="flex flex-col gap-4 p-5">
        <p className="sr-only" role="status">
          Carregando a retrospectiva…
        </p>
        <div className="h-11 rounded-xl bg-muted motion-safe:animate-pulse" />
        <div className="h-11 w-40 rounded-xl bg-muted motion-safe:animate-pulse" />
      </Card>
    )
  }

  const title = wrappedTitle(choice, result.period)
  const startIndex =
    playing === null || playing === 'start'
      ? 0
      : Math.max(
          0,
          screens.findIndex((s) => s.id === playing),
        )
  const current = Math.min(index ?? startIndex, Math.max(0, screens.length - 1))

  return (
    <>
      <Card className="flex flex-col gap-5 p-5">
        <div className="flex flex-col gap-1">
          <h2 className="text-lg font-semibold">{title}</h2>
          <p className="text-sm text-muted-foreground">{periodRange(result.period)}</p>
        </div>
        <PeriodPicker
          choice={choice}
          today={today}
          modes={WRAPPED_MODES}
          legend="Período da retrospectiva"
          onChange={(next) => {
            setIndex(null)
            onChoice(next)
          }}
        />
        {screens.length === 0 ? (
          <p className="text-muted-foreground">
            Nenhum gasto neste período, então ainda não tem retrospectiva. Escolha outro período
            para ver.
          </p>
        ) : (
          <div>
            <Button
              size="lg"
              onClick={() => {
                setIndex(0)
                onPlay('start')
              }}
            >
              <Play aria-hidden="true" />
              Começar
            </Button>
          </div>
        )}
      </Card>
      {playing !== null && screens.length > 0 && (
        <StoryViewer
          screens={screens}
          index={current}
          title={title}
          period={result.period}
          onIndexChange={setIndex}
          onDismissRecord={() => {
            const screen = screens[current]
            if (screen?.id !== 'retro-recorde') return
            markRecordSeen(recordKey(screen.record, screen.achievedOn))
            setIndex(Math.max(0, current - 1))
            setDismissed((n) => n + 1)
          }}
          onClose={() => {
            setIndex(null)
            onClose()
          }}
        />
      )}
    </>
  )
}
