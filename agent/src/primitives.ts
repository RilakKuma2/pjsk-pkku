import { shapeField, shapeThreshold } from './geometry'
import { fitMask } from './lettering'
import { face, resolveGlyph } from './fontData'
import { surface } from './canvas'
import { STROKES } from './contours'
import { create, shape, colors, type Layer } from './model'
import { layout } from './text'
import type { Primitive, Placement } from './optimizer'

// Sample the same fonts and contours as the editor. Each mask covers the
// complete source rectangle so that position and scale need no crop offsets.
export function primitives(useText: boolean, stroke = true, fontId = 1) {
  const result: Primitive[] = []
  const canvas = surface(96, 96)
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  for (let id = 1; id <= 11; id++) {
    const { values, width, height } = shapeField(id)
    const mask = Uint8Array.from({ length: 96 * 96 }, (_, i) => {
      const x = Math.floor((((i % 96) + 0.5) * width) / 96),
        y = Math.floor(((Math.floor(i / 96) + 0.5) * height) / 96)
      return +(values[y * width + x] >= shapeThreshold * 255)
    })
    result.push({ id, mask })
  }
  if (useText || stroke)
    for (const ch of (useText ? '■●◢◤▲◆' : '') + (stroke ? STROKES : '')) {
      if (!resolveGlyph(fontId, ch)) continue
      ctx.clearRect(0, 0, 96, 96)
      const l = { ...create('texts'), fontId, text: ch, size: 96 / (face(fontId)?.scale ?? 2), type: 514 }
      ctx.save()
      ctx.translate(48, 48)
      layout(ctx, l).draw()
      ctx.restore()
      const data = ctx.getImageData(0, 0, 96, 96).data
      const mask = Uint8Array.from({ length: 96 * 96 }, (_, i) => +(data[i * 4 + 3] > 128))
      if (mask.some(Boolean)) result.push({ id: 0, fontId, ch, mask, stroke: STROKES.includes(ch) })
    }
  return result
}
export function toLayer({ fontId = 1, x, y, w, h, r, id, ch, ink, alpha }: Placement): Layer {
  if (!ch) return shape(id, x, y, w, h, ink, alpha, r)
  return fitMask(fontId, ch, x, y, w, h, r, ink, alpha)
}
export const palette = colors.map(({ id, colorCode }) => {
  const n = parseInt(colorCode.slice(1), 16)
  return { id, r: n >> 16, g: (n >> 8) & 255, b: n & 255 }
})
