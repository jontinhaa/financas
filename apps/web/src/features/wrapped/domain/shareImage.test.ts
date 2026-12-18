/**
 * A imagem do resumo sem canvas de verdade (o jsdom não desenha): um
 * contexto falso grava as chamadas, e o PNG sai por compartilhar ou baixar.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { IMAGE_HEIGHT, IMAGE_WIDTH, saveSummaryImage, type SummaryImage } from './shareImage.ts'

const image: SummaryImage = {
  title: 'Retrospectiva 2026',
  periodText: '01 de jan. a 17 de dez.',
  totalText: 'R$ 1.234,56',
  rows: [{ label: 'Mês mais pesado', value: 'Março' }],
}

function fakeContext() {
  const texts: string[] = []
  const base: Record<string, unknown> = {
    fillText: (text: string) => texts.push(text),
    measureText: (text: string) => ({ width: text.length * 10 }),
    createRadialGradient: () => ({ addColorStop: () => undefined }),
  }
  const ctx = new Proxy(base, {
    get: (target, key: string) => (key in target ? target[key] : () => undefined),
    set: () => true,
  })
  return { ctx, texts }
}

let texts: string[] = []
let canvasSize: [number, number] = [0, 0]

beforeEach(() => {
  const fake = fakeContext()
  texts = fake.texts
  Object.defineProperty(document, 'fonts', {
    configurable: true,
    value: { ready: Promise.resolve() },
  })
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
    this: HTMLCanvasElement,
  ) {
    canvasSize = [this.width, this.height]
    return fake.ctx as unknown as CanvasRenderingContext2D
  })
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((done) => {
    done(new Blob(['png'], { type: 'image/png' }))
  })
})

afterEach(() => {
  vi.restoreAllMocks()
  Reflect.deleteProperty(navigator, 'canShare')
  Reflect.deleteProperty(navigator, 'share')
})

describe('imagem do resumo', () => {
  it('desenha 1080x1920 e baixa o PNG quando não dá para compartilhar arquivo', async () => {
    const created = vi.fn(() => 'blob:fake')
    URL.createObjectURL = created
    URL.revokeObjectURL = vi.fn()
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined)

    expect(await saveSummaryImage(image, 'resumo.png')).toBe('downloaded')
    expect(canvasSize).toEqual([IMAGE_WIDTH, IMAGE_HEIGHT])
    expect(texts).toEqual(expect.arrayContaining(['Fin4n', 'R$ 1.234,56', 'Março']))
    expect(click).toHaveBeenCalledOnce()
  })

  it('usa o compartilhar do sistema quando ele aceita arquivo', async () => {
    const share = vi.fn(() => Promise.resolve())
    Object.defineProperty(navigator, 'canShare', { configurable: true, value: () => true })
    Object.defineProperty(navigator, 'share', { configurable: true, value: share })

    expect(await saveSummaryImage(image, 'resumo.png')).toBe('shared')
    expect(share).toHaveBeenCalledOnce()
  })

  it('cancelar o compartilhar não baixa nada', async () => {
    Object.defineProperty(navigator, 'canShare', { configurable: true, value: () => true })
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      value: () => Promise.reject(new DOMException('cancelado', 'AbortError')),
    })
    expect(await saveSummaryImage(image, 'resumo.png')).toBe('cancelled')
  })
})
