/**
 * O conteúdo de cada tela da retrospectiva. Cada tela é texto grande sobre
 * um fundo escuro com um brilho na cor de destaque da tela; nada de gráfico.
 * Os botões que existem dentro de uma tela (revelar, salvar, fechar o
 * recorde) ficam acima das áreas de toque que passam as telas.
 */
import type { Period, WrappedScreen } from '@financas/core'
import { Download, Eye, Trophy } from 'lucide-react'
import { useState, type ReactNode } from 'react'

import { Button } from '../../../components/ui/button.tsx'
import { formatBRL, formatDay } from '@financas/app-data/lib/format.ts'
import {
  capitalize,
  formatMonthName,
  formatShortMonth,
  weekdayName,
} from '../../insights/ui/panelView.ts'
import { saveSummaryImage, type SaveOutcome } from '../domain/shareImage.ts'
import { imageFilename, periodRange, RECORD_TITLES, summaryImage } from '../domain/wrappedView.ts'

function Lead({ children }: { children: ReactNode }) {
  return <p className="text-lg text-muted-foreground md:text-xl">{children}</p>
}

function Big({ children }: { children: ReactNode }) {
  return (
    <p className="text-5xl font-semibold tracking-tight tabular-nums text-balance break-words md:text-6xl">
      {children}
    </p>
  )
}

function Detail({ children }: { children: ReactNode }) {
  return <p className="text-lg text-foreground/80 text-pretty md:text-xl">{children}</p>
}

/** Botões dentro da tela recebem cliques mesmo sobre as áreas de toque. */
const INTERACTIVE = 'pointer-events-auto'

function TotalScreen({ screen }: { screen: Extract<WrappedScreen, { id: 'retro-total' }> }) {
  return (
    <>
      <Lead>No total, você gastou</Lead>
      <Big>{formatBRL(screen.totalCents)}</Big>
      <Detail>
        Foram {screen.days} {screen.days === 1 ? 'dia' : 'dias'}, uma média de{' '}
        {formatBRL(screen.dailyAverageCents)} por dia.
      </Detail>
    </>
  )
}

function MonthsScreen({ screen }: { screen: Extract<WrappedScreen, { id: 'retro-meses' }> }) {
  return (
    <>
      <Lead>O mês mais pesado foi</Lead>
      <Big>{capitalize(formatMonthName(screen.heaviest.month))}</Big>
      <Detail>
        Com {formatBRL(screen.heaviest.cents)} em gastos. O mais tranquilo foi{' '}
        {formatMonthName(screen.lightest.month)}, com {formatBRL(screen.lightest.cents)}.
      </Detail>
    </>
  )
}

function WeekdayScreen({
  screen,
}: {
  screen: Extract<WrappedScreen, { id: 'retro-dia-perigoso' }>
}) {
  return (
    <>
      <Lead>O dia da semana em que você mais gasta é</Lead>
      <Big>{capitalize(weekdayName(screen.weekday))}</Big>
      <Detail>
        Em média, {formatBRL(screen.dailyAverageCents)} a cada {weekdayName(screen.weekday)}.
      </Detail>
    </>
  )
}

function PlaceScreen({ screen }: { screen: Extract<WrappedScreen, { id: 'retro-lugar' }> }) {
  const [shown, setShown] = useState(false)
  const { place } = screen
  return (
    <>
      <Lead>Fora as contas fixas, o lugar onde você mais gastou foi</Lead>
      {shown ? (
        <div
          tabIndex={-1}
          className="flex flex-col gap-5 outline-none"
          ref={(el) => {
            el?.focus()
          }}
        >
          <Big>{place.label}</Big>
          <Detail>
            {place.count} {place.count === 1 ? 'compra' : 'compras'}, somando{' '}
            {formatBRL(place.totalCents)}.
          </Detail>
        </div>
      ) : (
        <div>
          <Button
            size="lg"
            variant="secondary"
            className={INTERACTIVE}
            onClick={() => {
              setShown(true)
            }}
          >
            <Eye aria-hidden="true" />
            Revelar
          </Button>
        </div>
      )}
    </>
  )
}

function PurchasesScreen({
  screen,
}: {
  screen: Extract<WrappedScreen, { id: 'retro-maior-compra' }>
}) {
  return (
    <>
      <Lead>A maior compra de cada mês</Lead>
      <ul
        className={`${INTERACTIVE} -mx-1 max-h-[55dvh] divide-y divide-border overflow-y-auto px-1`}
        aria-label="Maior compra de cada mês"
      >
        {screen.byMonth.map(({ month, purchase }) => (
          <li key={month} className="flex items-baseline gap-3 py-2.5">
            <span className="w-12 shrink-0 text-sm text-muted-foreground capitalize">
              {formatShortMonth(month)}
            </span>
            <span className="min-w-0 flex-1 truncate">{purchase.description}</span>
            <span className="shrink-0 font-medium tabular-nums">{formatBRL(purchase.cents)}</span>
          </li>
        ))}
      </ul>
    </>
  )
}

const SAVE_MESSAGES: Record<SaveOutcome, string | null> = {
  shared: null,
  cancelled: null,
  downloaded: 'Imagem salva nos seus downloads.',
  failed: 'Não deu para gerar a imagem. Tente de novo.',
}

function SummaryScreen({
  screen,
  title,
  period,
}: {
  screen: Extract<WrappedScreen, { id: 'retro-resumo' }>
  title: string
  period: Period
}) {
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const image = summaryImage(screen, title, period)

  async function save() {
    setSaving(true)
    setMessage(null)
    const outcome = await saveSummaryImage(image, imageFilename(period))
    setSaving(false)
    setMessage(SAVE_MESSAGES[outcome])
  }

  return (
    <>
      <Lead>
        {title}, {periodRange(period)}
      </Lead>
      <Big>{image.totalText}</Big>
      <dl className="divide-y divide-border rounded-2xl border bg-card/80 px-4">
        {image.rows.map((row) => (
          <div key={row.label} className="flex items-baseline justify-between gap-4 py-3">
            <dt className="text-muted-foreground">{row.label}</dt>
            <dd className="min-w-0 truncate text-right font-medium">{row.value}</dd>
          </div>
        ))}
      </dl>
      <div className="flex flex-col items-start gap-2">
        <Button
          size="lg"
          className={INTERACTIVE}
          disabled={saving}
          onClick={() => {
            void save()
          }}
        >
          <Download aria-hidden="true" />
          {saving ? 'Gerando a imagem…' : 'Salvar imagem'}
        </Button>
        <p role="status" className="min-h-5 text-sm text-muted-foreground">
          {message}
        </p>
      </div>
    </>
  )
}

function RecordScreen({
  screen,
  onDismiss,
}: {
  screen: Extract<WrappedScreen, { id: 'retro-recorde' }>
  onDismiss: () => void
}) {
  return (
    <>
      <Trophy aria-hidden="true" className="size-10 text-chart-4" />
      <Lead>Recorde novo: {RECORD_TITLES[screen.record].toLowerCase()}</Lead>
      {screen.cents !== null && <Big>{formatBRL(screen.cents)}</Big>}
      <Detail>Batido em {formatDay(screen.achievedOn)}.</Detail>
      <div>
        <Button size="lg" variant="secondary" className={INTERACTIVE} onClick={onDismiss}>
          Fechar
        </Button>
      </div>
    </>
  )
}

export function ScreenContent({
  screen,
  title,
  period,
  onDismissRecord,
}: {
  screen: WrappedScreen
  title: string
  period: Period
  onDismissRecord: () => void
}) {
  switch (screen.id) {
    case 'retro-total':
      return <TotalScreen screen={screen} />
    case 'retro-meses':
      return <MonthsScreen screen={screen} />
    case 'retro-dia-perigoso':
      return <WeekdayScreen screen={screen} />
    case 'retro-lugar':
      return <PlaceScreen screen={screen} />
    case 'retro-maior-compra':
      return <PurchasesScreen screen={screen} />
    case 'retro-resumo':
      return <SummaryScreen screen={screen} title={title} period={period} />
    case 'retro-recorde':
      return <RecordScreen screen={screen} onDismiss={onDismissRecord} />
  }
}
