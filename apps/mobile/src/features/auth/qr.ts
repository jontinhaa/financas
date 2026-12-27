/**
 * O QR code do 2FA vem do Auth como SVG, com um retângulo por quadradinho: são
 * milhares de peças. Aqui viram um traçado só, com os pretos.
 */
export interface QrDrawing {
  size: number
  path: string
}

const attribute = (tag: string, name: string): number =>
  Number(new RegExp(`\\b${name}="(\\d+)`).exec(tag)?.[1] ?? Number.NaN)

export function readQr(dataUri: string): QrDrawing | null {
  const start = /^data:image\/svg\+xml;(?:charset=)?utf-8,/i.exec(dataUri)
  if (start === null) return null
  const raw = dataUri.slice(start[0].length)
  let svg = raw
  try {
    if (!raw.includes('<svg')) svg = decodeURIComponent(raw)
  } catch {
    return null
  }
  const size = attribute(/<svg[^>]*>/.exec(svg)?.[0] ?? '', 'width')
  const path = [...svg.matchAll(/<rect[^>]*>/g)]
    .map(([tag]) => tag)
    .filter((tag) => /fill:\s*(black|#000)/.test(tag))
    .map((tag) => {
      const [x, y, w, h] = ['x', 'y', 'width', 'height'].map((name) => attribute(tag, name))
      return `M${String(x)} ${String(y)}h${String(w)}v${String(h)}h-${String(w)}z`
    })
    .join('')
  return Number.isNaN(size) || path === '' || path.includes('NaN') ? null : { size, path }
}
