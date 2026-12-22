// JP slot 1 uses only sampled glyphs.
import { measurements } from './glyphMetrics'
import { surface } from './canvas'
import { inkCorrection } from './inkCorrection'
import { grid } from './measured'
import { fontKey, measuredGlyph, measuredMode } from './fontData'
import { clamp } from './model'

const padding = 5,
  gradient = padding + 1,
  boldWeight = 0.75
const ratioA = (gradient - 1) / gradient
function adjustment(key: string, bottom: number) {
  const [, shiftX, shiftY, dw, dh, bias, italicOrigin, pivotX = 0, pivotY = 0] = measurements[key] ?? [
    undefined,
    0,
    0,
    0,
    0,
    0,
  ]
  return {
    shiftX,
    shiftY,
    pivotX,
    pivotY,
    hasPivot: measurements[key]?.[7] !== undefined,
    stretchX: 1 + dw / 100,
    stretchY: 1 + dh / 100,
    bias,
    italicOrigin: italicOrigin ?? -bottom,
  }
}
type Glyph = ReturnType<typeof adjustment> & {
  key: string
  w: number
  h: number
  cx: number
  cy: number
  density?: number
  field: Float32Array
}
// A monospace cell centres the quad instead of using the normal bearing.
// Horizontal stretch and rotation operate around that quad’s centre.
export function glyphOffset(f: Glyph, italic: number, scale: number, rotate = 0, fixed = false) {
  const x = f.pivotX * scale,
    y = f.pivotY
  const c = Math.cos(rotate),
    s = Math.sin(rotate)
  return {
    x: (fixed && f.hasPivot ? 0 : f.shiftX - f.pivotX) + c * x - s * y + italic * f.italicOrigin,
    y: f.shiftY - f.pivotY + s * x + c * y,
  }
}
const fields = new Map<string, Glyph>()
const images = new Map<string, HTMLCanvasElement>()
let pixels = 0

// Fit the sampled ink into the same quad *before* applying any user tags.
// This keeps the italic, scale and rotation origins identical for fitGlyph,
// the text layout engine and glyph hit-testing. No font data is read here.
function correctedField(sample: NonNullable<ReturnType<typeof measuredGlyph>>, w: number, h: number) {
  const [dx, xx, xy, dy, yy, yx, edge, slope, outer, inner, far, xx2, xxy, xy2, yx2, yxy, yy2] =
    inkCorrection[sample.ch]
  const sw = sample.w * grid,
    sh = sample.h * grid
  const field = new Float32Array(w * h)
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++) {
      const x = i + 0.5 - w / 2,
        y = j + 0.5 - h / 2
      // Normalise the quadratic terms to about one unit at the em boundary.
      const X = x / 35,
        Y = y / 35
      const u = clamp(
        (dx + xx2 * X * X + xxy * X * Y + xy2 * Y * Y + x * (1 + xx / 100) + (xy * y) / 100 + sample.w / 2) *
          grid -
          0.5,
        0,
        sw - 1,
      )
      const v = clamp(
        (dy + yx2 * X * X + yxy * X * Y + yy2 * Y * Y + y * (1 + yy / 100) + (yx * x) / 100 + sample.h / 2) *
          grid -
          0.5,
        0,
        sh - 1,
      )
      const a = Math.min(Math.floor(u), sw - 2),
        b = Math.min(Math.floor(v), sh - 2)
      const tx = u - a,
        ty = v - b,
        k = a + b * sw,
        d = sample.field
      const raw =
        (d[k] * (1 - tx) + d[k + 1] * tx) * (1 - ty) + (d[k + sw] * (1 - tx) + d[k + sw + 1] * tx) * ty
      // Piecewise linear edge response in signed 75 pt pixels. The encoding
      // clips at -3.2, which must stay transparent even at full outline.
      const q = raw + edge
      field[i + j * w] =
        raw <= -3.18
          ? -3
          : clamp(
              q * (1 + slope / 100) +
                outer * Math.max(0, -q - 0.43) +
                inner * Math.max(0, q - 0.4) +
                far * Math.max(0, -q - 1.35),
              -3,
              3,
            )
    }
  return field
}

export function glyphField(id: number, ch: string, point: number): Glyph {
  const base = id + '/' + point + '/' + ch
  const key = fontKey(id) + '/' + base
  const cached = fields.get(key)
  if (cached) return cached
  const sample = measuredGlyph(id, ch)
  if (sample && measuredMode === 'reference' && measurements[base] && inkCorrection[ch]) {
    const [left, top, w, h] = measurements[base][0]
    const glyph = {
      ...adjustment(base, top + h),
      key,
      w,
      h,
      cx: left + w / 2,
      cy: top + h / 2,
      field: correctedField(sample, w, h),
    }
    fields.set(key, glyph)
    return glyph
  }
  if (sample) {
    const glyph = {
      ...sample,
      key,
      shiftX: 0,
      shiftY: 0,
      hasPivot: true,
      stretchX: 1,
      stretchY: 1,
      bias: 0.165,
      density: grid,
    }
    fields.set(key, glyph)
    return glyph
  }
  throw Error('실측하지 않은 글자입니다. ' + ch)
}
function channels(hex: string) {
  const full = hex.length < 6 ? [...hex.slice(1)].map((v) => v + v).join('') : hex.slice(1)
  return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16))
}

// TextContentView uses _UnderlayDilate. The underlay is visible even at
// zero width where face coverage is partial. Coefficients are empirical.
export function underlayWidth(outline: number) {
  return 0.016 + 3.31 * clamp(outline, 0, 1)
}
export function faceBias(g: Glyph, bold: boolean) {
  // Residual face dilation measured on JP Rodin's bold sample at size 96.
  return (bold ? (gradient * ratioA * boldWeight) / 8 + 0.22 : 0) - 0.165 + g.bias
}
export function shade(g: Glyph, ink: string, rim: string, outline: number, bold: boolean, zoom: number) {
  // Sample resolution and edge smoothing are independent of horizontal stretch.
  const z = clamp(Math.ceil(zoom * 2), 2, 8)
  const coverage = Math.max(0.7, Math.round(zoom * 32) / 32 / 1.29)
  const key = [g.key, ink, rim, outline, bold, z, coverage].join('/')
  const cached = images.get(key)
  if (cached) return cached
  const { w, h, field } = g
  const density = g.density ?? 1,
    fw = w * density,
    fh = h * density
  const tile = surface(w * z, h * z),
    ctx = tile.getContext('2d')!
  const image = ctx.createImageData(tile.width, tile.height),
    out = image.data
  const fill = channels(ink),
    under = channels(rim)
  const weight = faceBias(g, bold)
  const expand = underlayWidth(outline)
  for (let y = 0; y < h * z; y++) {
    const v = clamp(((y + 0.5) * density) / z - 0.5, 0, fh - 1),
      j = Math.min(fh - 2, Math.floor(v)),
      fy = v - j
    for (let x = 0; x < w * z; x++) {
      const u = clamp(((x + 0.5) * density) / z - 0.5, 0, fw - 1),
        i = Math.min(fw - 2, Math.floor(u)),
        fx = u - i
      const k = j * fw + i
      const raw =
        (field[k] * (1 - fx) + field[k + 1] * fx) * (1 - fy) +
        (field[k + fw] * (1 - fx) + field[k + fw + 1] * fx) * fy
      // The saturated atlas background must stay transparent at full outline.
      if (raw <= -2.97) continue
      const d = raw + weight
      const a = clamp(0.5 + d * coverage, 0, 1)
      const b = 0.97 * (1 - a) * clamp(0.5 + (d + expand) * coverage, 0, 1)
      if (a + b === 0) continue
      const n = 4 * (y * w * z + x)
      for (let c = 0; c < 3; c++) out[n + c] = (a * fill[c] + b * under[c]) / (a + b)
      out[n + 3] = (a + b) * 255
    }
  }
  ctx.putImageData(image, 0, 0)
  pixels += tile.width * tile.height
  while (pixels > 24_000_000 && images.size) {
    const [old, img] = images.entries().next().value!
    pixels -= img.width * img.height
    images.delete(old)
  }
  images.set(key, tile)
  return tile
}
