import { shapeHeight, type Layer } from './model'
import { shapeField } from './geometry'
import { surface } from './canvas'
import { paintShape } from './shapeRaster'

export const updated = new EventTarget()
const icons = new Map<number, string>()
export function shapeIcon(l: Layer) {
  const id = l.id!
  let icon = icons.get(id)
  if (!icon) {
    const canvas = surface(64, 64)
    const ctx = canvas.getContext('2d')!
    ctx.translate(32, 32)
    ctx.scale(64 / 1024, 64 / 1024)
    paintShape(ctx, shapeField(id), l, 1024, shapeHeight[id])
    icon = canvas.toDataURL()
    icons.set(id, icon)
  }
  return icon
}
