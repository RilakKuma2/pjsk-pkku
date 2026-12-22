import { W, H, angle, shapeInset, dimensions, type Layer } from './model'
import { shapeField } from './geometry'
import { paintShape } from './shapeRaster'
import { layout } from './text'

export type Box = {
  x: number
  y: number
  w: number
  h: number
  r: number
  inkHit?: (u: number, v: number) => boolean
}
export function local(b: Box, x: number, y: number) {
  const dx = x - b.x,
    dy = y - b.y,
    c = Math.cos(b.r),
    s = Math.sin(b.r)
  return [dx * c + dy * s, dy * c - dx * s]
}
export function hit(b: Box, x: number, y: number) {
  const [u, v] = local(b, x, y)
  if (b.inkHit) return b.inkHit(u, v)
  return Math.abs(u) < b.w / 2 && Math.abs(v) < b.h / 2
}
export function render(
  canvas: HTMLCanvasElement,
  layers: Layer[],
  info: Record<string, string> = {},
  transparent = false,
) {
  const ctx = canvas.getContext('2d')!
  const boxes: Box[] = [],
    missing: string[] = []
  const loading = 0
  ctx.resetTransform()
  ctx.fillStyle = 'white'
  if (transparent) ctx.clearRect(0, 0, canvas.width, canvas.height)
  else ctx.fillRect(0, 0, canvas.width, canvas.height)
  // The game rounds the viewport to whole pixels, keeping the text scale uniform.
  const sx = canvas.width / W
  const sy = Math.abs(canvas.height - H * sx) <= 1 ? sx : canvas.height / H
  ctx.setTransform(sx, 0, 0, sy, 0, (canvas.height - H * sy) / 2)
  layers.forEach((l, index) => {
    const { position: p, scale: s, visible } = l.objectData
    const box: Box = {
      x: W / 2 + p.x,
      y: H / 2 - p.y,
      w: 0,
      h: 0,
      r: (angle(l.objectData) * Math.PI) / 180,
    }
    boxes.push(box)
    if (!visible) return
    ctx.save()
    try {
      ctx.translate(box.x, box.y)
      ctx.rotate(box.r)
      ctx.scale(s.x, s.y)
      const text = l.kind === 'texts' ? layout(ctx, l) : undefined
      if (text?.missing) missing.push('레이어 ' + (index + 1) + ' 실측 글자 없음 ' + text.missing)
      const [w, h] = text ? [text.w, text.h] : dimensions(l)
      box.w = w * Math.abs(s.x)
      box.h = h * Math.abs(s.y)
      if (text) {
        if (typeof document !== 'undefined') box.inkHit = (u, v) => text.hit(u / s.x, v / s.y)
        text.draw()
      } else {
        const inset = shapeInset(l.outlineSize)
        box.w = (w - inset) * Math.abs(s.x) + 64
        box.h = (h - inset) * Math.abs(s.y) + 64
        box.inkHit = paintShape(ctx, shapeField(l.id!), l, w, h)
      }
    } catch {
      missing.push('#' + (index + 1))
    } finally {
      ctx.restore()
    }
  })
  return { boxes, missing, loading }
}
