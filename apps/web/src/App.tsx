import { APP_TIME_ZONE, toLocalDate } from '@financas/core'

// Tela provisória da fatia 1: só prova que o app enxerga o core.
// A interface de verdade (PWA, Tailwind, shadcn) chega na fatia 3.
export function App() {
  return (
    <main>
      <h1>Finanças</h1>
      <p>
        Fundação pronta. Hoje é {toLocalDate(new Date())} ({APP_TIME_ZONE}).
      </p>
    </main>
  )
}
