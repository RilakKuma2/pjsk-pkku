import { create, W, H, type Layer } from './model'
import { discMarkRatio, pastePosition } from './text'
import { face, resolveGlyph, requireFont } from './fontData'
import { glyphField, glyphOffset } from './tmpGlyph'

export type GlyphSpec = {
  glyph: string
  fontId?: number
  x: number
  y: number
  w: number
  h: number
  deg?: number
  alpha?: number
  colorId?: number
  hex?: string
  outlineColorId?: number
  outlineSize?: number
  italic?: number
  centerInk?: boolean
  bold?: boolean
}
function compact(n: number) {
  return String(+n.toFixed(4))
}
export function glyphTag(
  ch: string,
  size: number,
  scale: number,
  alpha = 1,
  hex?: string,
  italic?: number,
  bold = false,
) {
  const byte = Math.round(255 * alpha)
    .toString(16)
    .padStart(2, '0')
  const tint = hex ? '<' + hex + (alpha < 1 ? byte : '') + '>' : alpha < 1 ? '<alpha=#' + byte + '>' : ''
  const text =
    tint +
    (bold ? '<b>' : '') +
    (italic ? '<i angle=' + italic + '>' : '') +
    '<size=' +
    compact(size) +
    '>' +
    (scale === 1 ? '' : '<scale=' + compact(scale) + '>') +
    ch
  if (text.length > 60) throw Error('변형 태그를 포함해 60자를 초과했습니다.')
  return text
}

// The TMP mesh has a per-glyph pivot, while the advance used for line
// alignment is scaled. Preserve the requested ink position after rotation.
function place(x: number, y: number, dx: number, dy: number, deg: number) {
  const a = (deg * Math.PI) / 180
  return create(
    'texts',
    1,
    x + dx * Math.cos(a) - dy * Math.sin(a),
    y + dx * Math.sin(a) + dy * Math.cos(a),
    1,
    deg,
  )
}
export function fitGlyph(i: GlyphSpec): Layer {
  const { glyph: ch, fontId = 1, x, y, w, h, deg = 0, alpha = 1 } = i
  requireFont(fontId)
  const glyph = resolveGlyph(fontId, ch),
    m = face(fontId)!
  if (!glyph || Array.from(ch).length !== 1 || !ch.trim()) throw Error('지원되는 문자 한 글자가 필요합니다.')
  const f = glyphField(glyph.id, ch, m.point)
  // Leave existing recipes in their original coordinate system. New glyph
  // requests can compensate for the calibrated TMP quad before rotation.
  const z = h / Math.max(1, f.h - 10) / (i.centerInk ? f.stretchY : 1)
  const scale = w / Math.max(1, f.w - 10) / z / (i.centerInk ? f.stretchX : 1)
  const size = (z * m.point) / m.scale
  if (scale > 100 || size > 2048 || scale < 0.0001) throw Error('글자 배율을 벗어났습니다.')
  const shift = i.centerInk ? glyphOffset(f, Math.trunc(i.italic ?? 0) / 100, scale).x : 0
  const dx = (glyph.width * m.point * scale * 0.5 - f.cx - shift) * z
  const dy = -(f.cy + (m.ascent + m.descent) / 2 + (i.centerInk ? f.shiftY : 0)) * z
  return {
    ...place(x, y, dx, dy, deg),
    fontId,
    type: 514,
    size: 96,
    colorId: i.colorId ?? 1,
    outlineColorId: i.outlineColorId ?? 2,
    outlineSize: i.outlineSize ?? 0,
    text: glyphTag(ch, size, scale, alpha, i.hex, i.italic, i.bold),
  }
}
export function fitMask(
  fontId: number,
  ch: string,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  ink: number,
  alpha: number,
): Layer {
  const m = face(fontId)!,
    glyph = resolveGlyph(fontId, ch)!
  const f = glyphField(glyph.id, ch, m.point)
  // The optimizer stretches an entire em box, including side bearings.
  const dx = ((w - h) * (f.cx + f.shiftX - f.pivotX)) / m.point
  return {
    ...place(x, y, dx, 0, r),
    fontId,
    type: 514,
    size: 96,
    colorId: ink,
    text: glyphTag(ch, h / m.scale, w / h, alpha),
  }
}

// A flat rectangle on a new JP text layer. Keep all placement in the source
// so pasting it needs neither a drag nor an outline palette change.
export function fitMark({
  x,
  y,
  w,
  h,
  hex,
}: {
  x: number
  y: number
  w: number
  h: number
  hex: string
}): Layer {
  const prefix = pastePosition(x - W / 2, H / 2 - y) + '<mark=' + hex + '>'
  let best = '',
    error = Infinity
  // Fit fractional widths to the remaining UTF-16 budget.
  for (let i = 0; i <= 2; i++) {
    const size = +(h / 2).toFixed(i)
    if (size <= 0) continue
    for (let j = 0; j <= 4; j++) {
      const scale = +(w / (2 * size * discMarkRatio)).toFixed(j)
      if (scale <= 0 || scale > 100) continue
      const text =
        prefix +
        (size === 24 ? '' : '<size=' + size + '>') +
        (scale === 1 ? '' : '<scale=' + scale + '>') +
        '●'
      const delta = Math.max(Math.abs(2 * size - h), Math.abs(2 * size * scale * discMarkRatio - w))
      if (text.length <= 60 && delta < error) {
        best = text
        error = delta
      }
    }
  }
  if (error > 1) throw Error('60자 안에 이 크기의 단색 면을 만들 수 없습니다. 폭이나 높이를 조정하세요.')
  return { ...create('texts'), text: best, outlineColorId: 1 }
}
