import { color, clamp, type Layer } from './model'
import { face, resolveGlyph } from './fontData'
import { glyphField, glyphOffset, shade, faceBias, underlayWidth } from './tmpGlyph'

type Style = {
  size: number
  ink: string
  alpha: number
  bold: boolean
  italic: number
  under: string
  strike: string
  scale: number
  rotate: number
  offset: number
  gap: number
  fixed: number
  mark: string
  casing: string
  weight: number
}
type Glyph = Style & {
  ch: string
  x: number
  width: number
  field?: ReturnType<typeof glyphField>
  zoom: number
}
type Line = {
  glyphs: Glyph[]
  preferredWidth?: number
  unscaledDelta?: number
  width: number
  asc: number
  desc: number
  align: number
  leading?: number
}
const named: Record<string, string> = {
  red: '#ff0000',
  white: '#ffffff',
  blue: '#0000ff',
  green: '#008000',
  black: '#000000',
  yellow: '#ffff00',
  orange: '#ff8000',
  purple: '#a020f0',
  lightblue: '#add8e6',
  grey: '#808080',
}
function rgba(value: string) {
  const hex = named[value] ?? value
  if (!/^#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/i.test(hex)) return
  const rgb = hex.length < 6 ? '#' + [...hex.slice(1)].map((c) => c + c).join('') : hex
  return { ink: rgb.slice(0, 7), alpha: rgb.length === 9 ? parseInt(rgb.slice(7), 16) / 255 : 1 }
}
function empty(align: number): Line {
  return { glyphs: [], width: 0, asc: 0, desc: 0, align }
}
const numeric = /^[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:px|em|%)?$/
// The JP profile gives the text container 32 extra units on each side.
export const textPadding = 32
// JP font 1, highlighted ●. Widths measured at size 50 with scale 1/2/3/4
// are 46/92/138/184 pixels on the 800 px profile canvas.
export const discMarkRatio = 79 / 75

// In a left-aligned single glyph's preferred width TMP counts |pos|,
// but the pen advances by signed pos. voffset expands the line bounds.
export function pastePosition(x: number, y: number) {
  const dx = x + textPadding
  const pos = Math.round((2 * dx) / (dx < 0 ? 3 : 1))
  const vo = Math.round(2 * y)
  return (pos ? '<pos=' + pos + '>' : '') + (vo ? '<voffset=' + vo + '>' : '')
}

export function layout(ctx: CanvasRenderingContext2D, l: Layer) {
  const id = l.fontId ?? 1,
    metrics = face(id)
  const missing = new Set<string>()
  const factor = metrics?.scale ?? 2,
    point = metrics?.point ?? 75
  const asc = (metrics?.ascent ?? 66) / point,
    desc = (metrics?.descent ?? -9) / point
  const base = clamp(l.size ?? 24, 1, 1024)
  const initial: Style = {
    size: base,
    ink: color(l.colorId),
    alpha: 1,
    bold: false,
    italic: 0,
    under: '',
    strike: '',
    scale: 1,
    rotate: 0,
    offset: 0,
    gap: 0,
    fixed: 0,
    mark: '',
    casing: '',
    weight: 400,
  }
  let s = { ...initial }
  const stacks = new Map<string, Partial<Style>[]>()
  function push(key: string, change: Partial<Style>) {
    const stack = stacks.get(key) ?? []
    stack.push(Object.fromEntries(Object.keys(change).map((k) => [k, s[k as keyof Style]])))
    stacks.set(key, stack)
    Object.assign(s, change)
  }
  const aligns = [l.type ?? 513]
  let cursor = 0,
    indent = 0,
    lineIndent = 0,
    raw = false,
    leading: number | undefined
  const lines = [empty(aligns[0])]
  let line = lines[0]
  function newline() {
    line.leading = leading
    if (!line.glyphs.length) {
      line.asc = s.size * factor * asc
      line.desc = s.size * factor * desc
    }
    line = empty(aligns.at(-1)!)
    lines.push(line)
    cursor = indent + lineIndent
  }
  function close(key: string) {
    switch (key) {
      case 'noparse':
        raw = false
        return true
      // TMP has one FX matrix. Closing either tag clears it.
      case 'rotate':
      case 'scale':
        s.rotate = 0
        s.scale = 1
        return true
      case 'cspace':
        if (line.glyphs.length) {
          cursor -= s.gap
        }
        s.gap = 0
        return true
      case 'mspace':
        s.fixed = 0
        return true
      case 'voffset':
        s.offset = 0
        return true
      case 'line-height':
        leading = undefined
        return true
      case 'align':
        if (aligns.length > 1) aligns.pop()
        return true
      case 'indent':
        indent = 0
        return true
      case 'line-indent':
        lineIndent = 0
        return true
      case 'nobr':
        return true
      default: {
        const previous = stacks.get(key)?.pop()
        if (!previous) return false
        Object.assign(s, previous)
        return true
      }
    }
  }
  function applyTag(token: string) {
    const tag = token.match(
      /^<(\/)?([\w-]+|#[\da-f]+)(?:=("[^"]*"|'[^']*'|[^ >]+))?(?:\s+(angle|color)=("[^"]*"|'[^']*'|[^ >]+))?\s*>$/i,
    )
    if (!tag) return false
    const short = tag[2].startsWith('#')
    const key = short ? 'color' : tag[2].toLowerCase()
    if (raw && !(tag[1] && key === 'noparse')) return false
    if (tag[1]) return close(key)
    const value = (short ? tag[2] : (tag[3] ?? tag[5] ?? '')).replace(/["']/g, '').toLowerCase()
    const num = numeric.test(value) ? clamp(parseFloat(value), -32766, 32766) : NaN
    const percent = value.endsWith('%'),
      em = value.endsWith('em')
    const px = em ? s.size * num : num
    switch (key) {
      case 'noparse':
        raw = true
        break
      case 'br':
        newline()
        break
      case 'nobr':
        break
      case 'color': {
        const paint = rgba(value)
        if (!paint) return false
        push(key, paint)
        break
      }
      case 'alpha':
        if (!/^#[0-9a-f]{2}$/.test(value)) return false
        s.alpha = parseInt(value.slice(1), 16) / 255
        break
      case 'b':
        push(key, { bold: true })
        break
      case 'i':
        if (value && (!Number.isFinite(num) || Math.abs(num) > 180)) return false
        push(key, { italic: (value ? Math.trunc(num) : (metrics?.italic ?? 35)) / 100 })
        break
      case 'u':
      case 's':
      case 'mark': {
        const ink = value || (key === 'mark' ? '#ffff0040' : s.ink)
        if (!rgba(ink)) return false
        push(key, { [key === 'u' ? 'under' : key === 's' ? 'strike' : 'mark']: named[ink] ?? ink })
        break
      }
      case 'sup':
      case 'sub': {
        const sup = key === 'sup'
        push(key, {
          size: s.size * (sup ? (metrics?.sup ?? 0.5) : (metrics?.sub ?? 0.5)),
          offset: s.offset + s.size * factor * (sup ? asc : desc),
        })
        break
      }
      case 'allcaps':
      case 'uppercase':
      case 'lowercase':
      case 'smallcaps':
        push(key, { casing: key })
        break
      case 'align': {
        const a = (
          { left: 513, center: 514, right: 516, justified: 520, flush: 528 } as Record<string, number>
        )[value]
        if (!a) return false
        aligns.push(a)
        line.align = a
        break
      }
      default:
        if (!Number.isFinite(num)) return false
        if (percent && !['size', 'line-height', 'pos', 'indent', 'line-indent'].includes(key)) return false
        switch (key) {
          case 'size': {
            const valuePx = percent
              ? (base * num) / 100
              : em
                ? base * num
                : /^[+-]/.test(value)
                  ? base + num
                  : num
            push(key, { size: clamp(valuePx, 0, 2048) })
            break
          }
          case 'font-weight':
            push(key, { weight: num })
            break
          case 'scale':
            s.scale = clamp(num, -100, 100)
            s.rotate = 0
            break
          case 'rotate':
            s.rotate = (-num * Math.PI) / 180
            s.scale = 1
            break
          case 'space':
            cursor += px
            break
          case 'pos':
            cursor = percent ? ((line.width + 64) * num) / 100 : px
            break
          case 'indent':
            indent = percent ? ((line.width + 64) * num) / 100 : px
            cursor = indent
            break
          case 'line-indent':
            lineIndent = percent ? ((line.width + 64) * num) / 100 : px
            cursor += lineIndent
            break
          case 'voffset':
            s.offset = px
            break
          case 'cspace':
            s.gap = px
            break
          case 'mspace':
            s.fixed = px
            break
          case 'line-height':
            leading = percent ? (((base * factor * (metrics?.line ?? 150)) / point) * num) / 100 : px
            break
          default:
            return false
        }
    }
    return true
  }
  for (const token of (l.text ?? '').split(/(<[^<>\n]+>|\n)/g)) {
    if (token === '\n') {
      newline()
      continue
    }
    if (token[0] === '<' && applyTag(token)) continue
    for (const original of token) {
      if (original === '\r' || original === '\u200b' || original === '\u2060') continue
      const ch =
        s.casing === 'lowercase' ? original.toLowerCase() : s.casing ? original.toUpperCase() : original
      const size = s.size * factor * (s.casing === 'smallcaps' && ch !== original ? 0.8 : 1)
      if (ch === '\t') {
        const tab = ((metrics?.tab ?? 26) * (metrics?.tabSize ?? 10) * size) / point
        if (tab > 0) cursor = (Math.floor(cursor / tab) + 1) * tab
        line.width = cursor
        continue
      }
      const g = resolveGlyph(id, ch)
      if (!g) missing.add(ch)
      const resolved = g ?? resolveGlyph(id, '□')
      // An opaque, single-disc highlight below is painted as a plain rectangle.
      const glyph = g || (id === 1 && ch === '●' && s.mark && !metrics) ? ch : '□'
      const field =
        resolved && size > 0 && !/^\s$/u.test(ch) ? glyphField(resolved.id, glyph, point) : undefined
      const zoom = size / point
      const natural = (resolved?.width ?? 1) * size
      if (line.align & 1 && !s.fixed && !line.glyphs.length) line.preferredWidth = Math.abs(cursor) + natural
      const width = s.fixed || natural * s.scale
      // The left-aligned TMP container measures the unscaled run, but the pen
      // advances with the FX scale. Keep cspace in both coordinate systems.
      if (line.align & 1 && !s.fixed) line.unscaledDelta = (line.unscaledDelta ?? 0) + natural - width
      const bold = s.bold || s.weight >= 700
      const x = cursor + (s.fixed ? s.fixed / 2 : (field?.cx ?? point / 2) * zoom)
      line.glyphs.push({ ...s, field, zoom, bold, size, ch: glyph, width, x })
      line.asc = Math.max(line.asc, size * asc + s.offset)
      line.desc = Math.min(line.desc, size * desc + s.offset)
      cursor += width + s.gap + (bold && !s.fixed ? (metrics?.bold ?? 7) * base * 0.01 : 0)
      line.width = cursor - s.gap - (bold && !s.fixed ? (metrics?.bold ?? 7) * base * 0.01 : 0)
    }
  }
  if (!line.glyphs.length) {
    line.asc = s.size * factor * asc
    line.desc = s.size * factor * desc
  }
  const gap = (l.lineSpacing ?? 0) * factor * 1.325 * base * 0.01
  const fontGap = ((metrics?.line ?? 150) / point - asc + desc) * base * factor
  // With a positioned single stroke, TMP includes the original baseline
  // in the line bounds and measures the absolute distance to the pen.
  for (const row of lines) {
    if (row.glyphs.length !== 1) continue
    const g = row.glyphs[0]
    row.asc = Math.max(row.asc, g.size * asc)
    row.desc = Math.min(row.desc, g.size * desc)
  }
  const w = Math.max(
    1,
    ...lines.map((row) =>
      row.glyphs.length === 1 && row.preferredWidth !== undefined
        ? row.preferredWidth
        : Math.abs(row.width + (row.unscaledDelta ?? 0)),
    ),
  )
  const baselines = [lines[0].asc]
  for (let i = 1; i < lines.length; i++) {
    const prev = lines[i - 1]
    baselines[i] = baselines[i - 1] + (prev.leading ?? lines[i].asc - prev.desc + fontGap) + gap
  }
  const h = baselines.at(-1)! - lines.at(-1)!.desc
  const placements = lines.flatMap((row, i) => {
    // TMP centres against maxAdvance. The last glyph's cspace contributes
    // even when the closing tag follows it. A later untagged glyph resets it.
    const advance = row.width + 2 * (row.glyphs.at(-1)?.gap ?? 0)
    const start = row.align & 1 ? -w / 2 - textPadding : row.align & 4 ? w / 2 - advance : -advance / 2
    const baseline = baselines[i] - h / 2
    return row.glyphs.map((g) => {
      const offset = g.field ? glyphOffset(g.field, g.italic, g.scale, g.rotate, !!g.fixed) : { x: 0, y: 0 }
      // An opaque mark covers the disc and its underlay. Unlike the advance,
      // the centre of this rectangle stays fixed when scaling the glyph.
      const discMark =
        id === 1 &&
        row.glyphs.length === 1 &&
        g.ch === '●' &&
        !!g.mark &&
        rgba(g.mark)?.alpha === 1 &&
        g.alpha === 1 &&
        !g.italic &&
        !g.fixed &&
        !g.rotate &&
        !g.bold &&
        !g.under &&
        !g.strike &&
        !l.outlineSize &&
        g.scale > 0
      const pen = start + g.x
      const left = pen - (g.fixed ? g.width / 2 : (g.field?.cx ?? point / 2) * g.zoom)
      const markWidth = discMark ? g.width * discMarkRatio : g.width
      return {
        g,
        left,
        discMark,
        markLeft: discMark ? pen - markWidth / 2 : left,
        markWidth,
        pen,
        x: start + g.x + offset.x * g.zoom,
        y: baseline - g.offset + ((g.field?.cy ?? 0) + offset.y) * g.zoom,
        baseline: baseline - g.offset,
      }
    })
  })
  return {
    missing: placements.length === 1 && placements[0].discMark ? '' : [...missing].join(''),
    w: w + 64,
    h: Math.abs(h) + 64,
    placements,
    hit(u: number, v: number) {
      return placements.some(({ x, y, g, baseline, discMark, markLeft, markWidth }) => {
        if (!g.alpha || !g.zoom || !g.scale) return false
        if (
          g.mark &&
          Math.abs(u - (markLeft + markWidth / 2)) <= Math.abs(markWidth) / 2 &&
          v >= baseline - asc * g.size &&
          v <= baseline - desc * g.size
        )
          return true
        const f = g.field
        if (discMark || !f) return false
        const c = Math.cos(g.rotate),
          s = Math.sin(g.rotate)
        const dy = (-(u - x) * s + (v - y) * c) / g.zoom / f.stretchY
        const dx = ((u - x) * c + (v - y) * s) / g.zoom / g.scale + dy * g.italic
        const ix = Math.floor(dx / f.stretchX + f.w / 2),
          iy = Math.floor(dy + f.h / 2)
        if (ix < 0 || iy < 0 || ix >= f.w || iy >= f.h) return false
        const density = f.density ?? 1,
          mid = Math.floor(density / 2)
        const d = f.field[(iy * density + mid) * f.w * density + ix * density + mid]
        return d > -2.97 && d + faceBias(f, g.bold) + underlayWidth(l.outlineSize ?? 0) >= -0.65
      })
    },
    draw() {
      const transform = ctx.getTransform()
      const device = Math.max(Math.hypot(transform.a, transform.b), Math.hypot(transform.c, transform.d))
      for (const { g, x, y, baseline, left, discMark, markLeft, markWidth } of placements) {
        if (!g.size || g.alpha === 0) continue
        ctx.save()
        ctx.globalAlpha *= g.alpha
        if (g.mark) {
          ctx.fillStyle = g.mark
          ctx.fillRect(markLeft, baseline - asc * g.size, markWidth, g.size * (asc - desc))
        }
        for (const [ink, offset] of [
          [g.under, -7.5],
          [g.strike, 16.8],
        ] as const) {
          if (ink) {
            ctx.fillStyle = ink
            ctx.fillRect(left, baseline - (offset + 1.875) * g.zoom, g.width, 3.75 * g.zoom)
          }
        }
        if (!discMark && g.field && g.scale !== 0) {
          const tile = shade(
            g.field,
            g.ink,
            color(l.outlineColorId),
            l.outlineSize ?? 0,
            g.bold,
            g.zoom * device,
          )
          const gw = g.field.w * g.zoom,
            gh = g.field.h * g.zoom
          ctx.translate(x, y)
          ctx.rotate(g.rotate)
          ctx.scale(g.scale, g.field.stretchY)
          if (g.italic) ctx.transform(1, 0, -g.italic, 1, 0, 0)
          ctx.scale(g.field.stretchX, 1)
          ctx.drawImage(tile, -gw / 2, -gh / 2, gw, gh)
        }
        ctx.restore()
      }
    },
  }
}
