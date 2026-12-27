/** Livre por dia no widget: só se a pessoa ligar, e nunca com os valores escondidos. */
import { formatBRL } from '@financas/app-data/lib/format.ts'
import { freeChoices, type FreeMoney, type LocalDate } from '@financas/core'
import { useEffect, useSyncExternalStore } from 'react'

import { prefs } from '../../lib/deviceStorage.ts'
import { phone } from '../../lib/phone.ts'
import { useValuesHidden } from '../../lib/privacy.ts'
import { useSessionMode } from '../session/SessionRoot.tsx'

const NAME = 'widget-com-valor'
let shown = prefs.get(NAME) === 'sim'
const listeners = new Set<() => void>()

export function setWidgetValue(value: boolean): void {
  shown = value
  prefs.set(NAME, value ? 'sim' : 'nao')
  if (!value) clearWidget()
  for (const listener of listeners) listener()
}

export function useWidgetValue(): boolean {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    () => shown,
  )
}

export function clearWidget(): void {
  phone?.setWidget(null, null, null)
}

/** Os dois valores, em reais inteiros para baixo: com centavos não cabem numa linha. */
export function widgetText(free: FreeMoney): { title: string; value: string } {
  const choices = freeChoices(free)
  const [first] = choices
  if (choices.length < 2 || first === undefined) {
    return {
      title: first?.kind === 'keeping' ? 'Por dia, guardando a fatura' : 'Livre por dia',
      value: formatBRL(first?.perDayCents ?? 0),
    }
  }
  const whole = (cents: number) => formatBRL(Math.floor(cents / 100) * 100).replace(/,00$/, '')
  return {
    title: 'Por dia, guardando a fatura ou não',
    value: choices.map((c) => whole(c.perDayCents)).join(' ou '),
  }
}

/** `null` = não deu para calcular agora: o widget fica só com os botões. */
export function useFreeOnWidget(free: FreeMoney | null, today: LocalDate): void {
  const wanted = useWidgetValue()
  const hidden = useValuesHidden()
  const { isDemo } = useSessionMode()
  const show = wanted && !hidden && !isDemo
  const text = free === null ? null : widgetText(free)
  const title = text?.title ?? null
  const value = text?.value ?? null
  useEffect(() => {
    if (show && title !== null) phone?.setWidget(title, value, today)
    else clearWidget()
  }, [show, title, value, today])
}
