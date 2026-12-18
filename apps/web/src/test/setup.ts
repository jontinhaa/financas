import '@testing-library/jest-dom/vitest'

import { cleanup, configure } from '@testing-library/react'
import { afterEach } from 'vitest'

// As telas carregam sob demanda (lazy) e leem várias coisas antes de aparecer.
// Com a suíte inteira em paralelo, o 1 s padrão do findBy/waitFor às vezes não
// basta; 3 s é só o teto da espera, teste que passa continua rápido.
configure({ asyncUtilTimeout: 3000 })

afterEach(() => {
  cleanup()
})

// O jsdom não tem ResizeObserver (o Checkbox do Radix usa) nem área de transferência.
class ResizeObserverStub {
  observe(): void {
    // nada a observar no jsdom
  }
  unobserve(): void {
    // idem
  }
  disconnect(): void {
    // idem
  }
}
globalThis.ResizeObserver = ResizeObserverStub

Object.defineProperty(navigator, 'clipboard', {
  value: { writeText: () => Promise.resolve() },
  configurable: true,
})

// O jsdom não rola a tela: o chat do Financin pede para ir até a última mensagem.
Element.prototype.scrollIntoView = function scrollIntoView(): void {
  // nada a rolar no jsdom
}

// O jsdom não tem matchMedia. Padrão: nenhuma preferência ligada; o teste de
// "menos movimento" troca por um que responde sim.
if (typeof window.matchMedia !== 'function') {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: (query: string): MediaQueryList =>
      ({
        matches: false,
        media: query,
        onchange: null,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
        dispatchEvent: () => false,
      }) as unknown as MediaQueryList,
  })
}
