import { surface } from './canvas'
import { shapeHeight } from './model'
import { distances } from './distance'

// Logical coordinates before the layer transform. Keep the native aspect ratio of
// each primitive, including the short triangle, star and heart drawing boxes.
type Point = [number, number]
function polygon(ctx: CanvasRenderingContext2D, points: Point[], radii: number[] = []) {
  const last = points.at(-1)!,
    first = points[0]
  ctx.moveTo((last[0] + first[0]) / 2, (last[1] + first[1]) / 2)
  points.forEach(([x, y], i) => {
    const next = points[(i + 1) % points.length]
    if (radii[i]) ctx.arcTo(x, y, next[0], next[1], radii[i])
    else ctx.lineTo(x, y)
  })
}
function path(ctx: CanvasRenderingContext2D, id: number) {
  ctx.beginPath()
  switch (id) {
    case 1:
      ctx.arc(512.5, 512.5, 442.5, 0, 2 * Math.PI)
      break
    case 2:
      polygon(ctx, [
        [512.5, 68.6],
        [953.2, 831.9],
        [71.8, 831.9],
      ])
      break
    case 3:
      ctx.rect(70.1, 70.1, 884.8, 884.8)
      break
    case 4:
      ctx.roundRect(70.1, 70.1, 884.8, 884.8, 171.7)
      break
    case 5: {
      // Only round the five outer tips. The valleys stay sharp.
      const star: Point[] = [
        [512.6, 26.3],
        [672.5, 308.2],
        [991.8, 374],
        [773.8, 614.2],
        [809.5, 937.3],
        [513.2, 804.7],
        [214.4, 937.1],
        [251.1, 614.2],
        [32.2, 374.1],
        [351.7, 308.2],
      ]
      polygon(
        ctx,
        star,
        star.map((_, i) => (i % 2 ? 0 : 41.6)),
      )
      break
    }
    case 6:
      // The lobes are slightly asymmetric, with a rounded lower point.
      ctx.moveTo(68.5, 322.5)
      ctx.bezierCurveTo(69, 165, 185, 67, 291.5, 68.5)
      ctx.bezierCurveTo(343, 68, 442, 89, 512.5, 246)
      ctx.bezierCurveTo(567, 144, 654, 72, 749, 73)
      ctx.bezierCurveTo(856, 71.5, 955.5, 167.4, 954, 310)
      ctx.bezierCurveTo(951, 426.6, 916, 525.3, 555, 855)
      ctx.bezierCurveTo(513.3, 888.2, 492.5, 867.3, 471, 855)
      ctx.bezierCurveTo(229.2, 634.2, 64.5, 496.6, 68.5, 322.5)
      break
    case 7: {
      const r = 385.55 / Math.cos(Math.PI / 6)
      polygon(
        ctx,
        Array.from({ length: 6 }, (_, i) => [
          511.5 + r * Math.sin((i * Math.PI) / 3),
          512.5 - r * Math.cos((i * Math.PI) / 3),
        ]),
      )
      break
    }
    case 8: {
      const r = 432.75 / Math.cos(Math.PI / 8)
      polygon(
        ctx,
        Array.from({ length: 8 }, (_, i) => [
          512 + r * Math.sin(((i + 0.5) * Math.PI) / 4),
          512.3 - r * Math.cos(((i + 0.5) * Math.PI) / 4),
        ]),
      )
      break
    }
    case 9: {
      // Intersect two ellipses, keeping the outer left arc and the inner return arc.
      const outer = Math.acos((869 - 562.1) / 413.7),
        inner = Math.acos((869 - 757.8) / 299)
      ctx.ellipse(562.1, 512.5, 413.7, 421.5, 0, outer, 2 * Math.PI - outer)
      ctx.ellipse(757.8, 512.5, 299, 304.7, 0, 2 * Math.PI - inner, inner, true)
      break
    }
    case 10: {
      const angle = Math.atan(0.58)
      ctx.moveTo(512.6, 113.15)
      ctx.lineTo(745.1, 513.7)
      ctx.ellipse(512.5, 645.5, 269, 269.5, 0, -angle, Math.PI + angle)
      ctx.lineTo(279.6, 513.7)
      break
    }
    case 11:
      polygon(
        ctx,
        [
          [565.85, 74.55],
          [334.95, 483.5],
          [505.45, 607.75],
          [405.5, 951.45],
          [692.55, 531],
          [498.75, 390.8],
        ],
        [0, 31, 23, 0, 31, 32],
      )
      break
    default:
      throw Error('지원하지 않는 도형 번호')
  }
  ctx.closePath()
  ctx.fill()
}

export type ShapeField = { width: number; height: number; values: Uint8Array }
const fields = new Map<number, ShapeField>()
export const shapeThreshold = 0.523
export function shapeField(id: number): ShapeField {
  const cached = fields.get(id)
  if (cached) return cached
  const width = 1024,
    height = shapeHeight[id]
  if (!height) throw Error('지원하지 않는 도형 번호')
  const ctx = surface(width, height).getContext('2d')!
  path(ctx, id)
  const data = ctx.getImageData(0, 0, width, height).data
  const inside = new Float32Array(width * height),
    outside = new Float32Array(width * height)
  for (let i = 0; i < inside.length; i++) {
    const alpha = data[4 * i + 3] / 255
    inside[i] = alpha === 1 ? 1e8 : Math.max(0, alpha - 0.5) ** 2
    outside[i] = alpha === 0 ? 1e8 : Math.max(0, 0.5 - alpha) ** 2
  }
  distances(inside, width, height)
  distances(outside, width, height)
  const values = new Uint8ClampedArray(inside.length)
  for (let i = 0; i < values.length; i++) {
    const d = Math.sqrt(inside[i]) - Math.sqrt(outside[i])
    values[i] = shapeThreshold * 255 + d * 2.43
  }
  const field = { width, height, values: new Uint8Array(values.buffer) }
  fields.set(id, field)
  return field
}
