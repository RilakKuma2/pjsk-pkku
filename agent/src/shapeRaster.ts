import { surface } from './canvas'
import { clamp, color, type Layer } from './model'

import { shapeThreshold, type ShapeField } from './geometry'

// Measured JP circle at 0–100% outline. ColorShapeContentViewBase sets
// OutlineFillRatio to 0.95 * size and FaceDilate to -0.5 * that ratio.
function thresholds(size: number) {
  const ratio = 0.95 * size
  return {
    outer: 255 * Math.min(shapeThreshold - 0.067 * size, 1.002 - 0.75 * ratio),
    inner: 255 * Math.max(shapeThreshold + 0.103 * size, 0.502 + 0.25 * ratio),
  }
}

const cache = new Map<string, HTMLCanvasElement>()
let pixels = 0
export function paintShape(ctx: CanvasRenderingContext2D, img: ShapeField, l: Layer, w: number, h: number) {
  const { a, b, c, d, e, f } = ctx.getTransform()
  const det = a * d - b * c
  const rx = (Math.abs(a) * w + Math.abs(c) * h) / 2
  const ry = (Math.abs(b) * w + Math.abs(d) * h) / 2
  const left = Math.max(0, Math.floor(e - rx)),
    top = Math.max(0, Math.floor(f - ry))
  const width = Math.min(ctx.canvas.width, Math.ceil(e + rx)) - left
  const height = Math.min(ctx.canvas.height, Math.ceil(f + ry)) - top
  if (!det || width <= 0 || height <= 0) return
  const data = img.values
  const tw = img.width,
    th = img.height
  const { outer, inner } = thresholds(clamp(l.outlineSize ?? 0, 0, 1))
  const fill = parseInt(color(l.colorId).slice(1), 16)
  const rim = parseInt(color(l.outlineColorId).slice(1), 16)
  const alpha = l.alpha ?? 1,
    edgeAlpha = l.outlineAlpha ?? 1
  const sample = (u: number, v: number) => {
    const x = (u / w + 0.5) * tw - 0.5,
      y = (v / h + 0.5) * th - 0.5
    if (x < 0 || y < 0 || x >= tw - 1 || y >= th - 1) return 0
    const i = Math.floor(x),
      j = Math.floor(y),
      k = j * tw + i
    const tx = x - i,
      ty = y - j
    return (
      (data[k] * (1 - tx) + data[k + 1] * tx) * (1 - ty) +
      (data[k + tw] * (1 - tx) + data[k + tw + 1] * tx) * ty
    )
  }
  const key = [
    l.id,
    a,
    b,
    c,
    d,
    e - left,
    f - top,
    width,
    height,
    fill,
    rim,
    outer,
    inner,
    alpha,
    edgeAlpha,
  ].join('/')
  let tile = cache.get(key)
  if (!tile) {
    tile = surface(width, height)
    const target = tile.getContext('2d')!
    const frame = target.createImageData(width, height)
    const out = frame.data
    for (let y = 0; y < height; y++) {
      const py = top + y + 0.5 - f
      for (let x = 0; x < width; x++) {
        const px = left + x + 0.5 - e
        const value = sample((d * px - c * py) / det, (a * py - b * px) / det)
        const coverage = clamp(0.5 + (value - outer) / 2.5, 0, 1)
        if (!coverage) continue
        const edge = value < inner && inner > outer
        const paint = edge ? rim : fill
        const k = (y * width + x) * 4
        out[k] = paint >> 16
        out[k + 1] = (paint >> 8) & 255
        out[k + 2] = paint & 255
        out[k + 3] = 255 * coverage * (edge ? edgeAlpha : alpha)
      }
    }
    target.putImageData(frame, 0, 0)
    pixels += width * height
    while (cache.size && (pixels > 12000000 || cache.size >= 256)) {
      const [key, image] = cache.entries().next().value!
      pixels -= image.width * image.height
      cache.delete(key)
    }
    cache.set(key, tile)
  }
  ctx.resetTransform()
  ctx.drawImage(tile, left, top)
  return (u: number, v: number) => {
    const value = sample(u / l.objectData.scale.x, v / l.objectData.scale.y)
    return value >= outer && (value < inner ? edgeAlpha : alpha) > 0
  }
}
