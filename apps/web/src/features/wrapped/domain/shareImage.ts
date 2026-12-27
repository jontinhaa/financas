/**
 * A imagem do resumo da retrospectiva (ADR 0036): um canvas de 1080x1920
 * desenhado com a API do navegador, sem html-to-image. As cores e a fonte
 * saem dos tokens do index.css. A imagem só sai do aparelho se a pessoa
 * compartilhar: com Web Share de arquivo, abre a folha do sistema; sem ele,
 * baixa o PNG.
 */

export const IMAGE_WIDTH = 1080
export const IMAGE_HEIGHT = 1920

export interface SummaryImage {
  /** "Retrospectiva 2026" */
  title: string
  /** "1º de jan. a 17 de dez." */
  periodText: string
  totalText: string
  rows: readonly { label: string; value: string }[]
}

interface Palette {
  background: string
  card: string
  border: string
  foreground: string
  muted: string
  accent: string
  font: string
}

function palette(): Palette {
  const style = getComputedStyle(document.documentElement)
  const token = (name: string, fallback: string) => style.getPropertyValue(name).trim() || fallback
  return {
    background: token('--background', '#000'),
    card: token('--card', '#111'),
    border: token('--border', '#333'),
    foreground: token('--foreground', '#fff'),
    muted: token('--muted-foreground', '#aaa'),
    accent: token('--chart-1', '#38f'),
    font: getComputedStyle(document.body).fontFamily || 'system-ui, sans-serif',
  }
}

/** Corta o texto com reticências para caber na largura. */
function fit(ctx: CanvasRenderingContext2D, text: string, width: number): string {
  if (ctx.measureText(text).width <= width) return text
  let cut = text
  while (cut.length > 1 && ctx.measureText(`${cut}…`).width > width) cut = cut.slice(0, -1)
  return `${cut.trimEnd()}…`
}

export function drawSummary(ctx: CanvasRenderingContext2D, data: SummaryImage, p: Palette): void {
  const W = IMAGE_WIDTH
  const H = IMAGE_HEIGHT
  const pad = 96
  ctx.fillStyle = p.background
  ctx.fillRect(0, 0, W, H)

  // Um brilho só, na cor de destaque, atrás do número grande.
  const glow = ctx.createRadialGradient(W / 2, 640, 40, W / 2, 640, 720)
  glow.addColorStop(0, `${p.accent}55`)
  glow.addColorStop(1, `${p.accent}00`)
  ctx.fillStyle = glow
  ctx.fillRect(0, 0, W, H)

  ctx.textBaseline = 'alphabetic'
  ctx.fillStyle = p.foreground
  ctx.font = `700 64px ${p.font}`
  ctx.fillText('Fin4n', pad, 200)

  ctx.fillStyle = p.muted
  ctx.font = `500 44px ${p.font}`
  ctx.fillText(fit(ctx, data.title, W - pad * 2), pad, 420)
  ctx.font = `400 36px ${p.font}`
  ctx.fillText(fit(ctx, data.periodText, W - pad * 2), pad, 480)

  ctx.fillStyle = p.foreground
  ctx.font = `700 132px ${p.font}`
  ctx.fillText(fit(ctx, data.totalText, W - pad * 2), pad, 680)
  ctx.fillStyle = p.muted
  ctx.font = `400 40px ${p.font}`
  ctx.fillText('gastos no período', pad, 750)

  // Cartão com as linhas do resumo.
  const top = 880
  const rowHeight = 190
  const cardHeight = data.rows.length * rowHeight + 40
  ctx.fillStyle = p.card
  ctx.strokeStyle = p.border
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.roundRect(pad - 32, top, W - (pad - 32) * 2, cardHeight, 48)
  ctx.fill()
  ctx.stroke()

  data.rows.forEach((row, i) => {
    const y = top + 40 + i * rowHeight
    ctx.fillStyle = p.muted
    ctx.font = `400 36px ${p.font}`
    ctx.fillText(fit(ctx, row.label, W - pad * 2), pad, y + 60)
    ctx.fillStyle = p.foreground
    ctx.font = `600 60px ${p.font}`
    ctx.fillText(fit(ctx, row.value, W - pad * 2), pad, y + 136)
    if (i < data.rows.length - 1) {
      ctx.fillStyle = p.border
      ctx.fillRect(pad, y + rowHeight - 6, W - pad * 2, 2)
    }
  })

  ctx.fillStyle = p.muted
  ctx.font = `400 32px ${p.font}`
  ctx.fillText('Feito no Fin4n', pad, H - 120)
}

export type SaveOutcome = 'shared' | 'downloaded' | 'cancelled' | 'failed'

/** Desenha, e compartilha ou baixa. Nada vai a servidor. */
export async function saveSummaryImage(data: SummaryImage, filename: string): Promise<SaveOutcome> {
  try {
    await document.fonts.ready
    const canvas = document.createElement('canvas')
    canvas.width = IMAGE_WIDTH
    canvas.height = IMAGE_HEIGHT
    const ctx = canvas.getContext('2d')
    if (ctx === null) return 'failed'
    drawSummary(ctx, data, palette())
    const blob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob(resolve, 'image/png')
    })
    if (blob === null) return 'failed'
    const file = new File([blob], filename, { type: 'image/png' })
    if ('canShare' in navigator && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title: data.title })
        return 'shared'
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') return 'cancelled'
        // Outra falha do compartilhar: cai para o download.
      }
    }
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = filename
    link.rel = 'noopener'
    document.body.append(link)
    link.click()
    link.remove()
    URL.revokeObjectURL(url)
    return 'downloaded'
  } catch {
    return 'failed'
  }
}
