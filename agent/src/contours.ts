import type { Placement, Primitive, Target } from './optimizer'

// All of these code points are present in the JP Rodin DB font cmap.
export const STROKES = '一ー─ノ丿しつへくフレソハゝ乀丶亅⌒（）〜СГЛЗУЧЭглсзч'
export type Point = { x: number; y: number }
export type Focus = Point & { radius: number }
export function priority(focus: Focus | undefined, x: number, y: number) {
  if (!focus) return 1
  const d2 = ((x - focus.x) ** 2 + (y - focus.y) ** 2) / focus.radius ** 2
  return d2 >= 2.25 ? 1 : 1 + 6 * (1 - d2 / 2.25) ** 2
}
type Edge = Point & { strength: number; tx: number; ty: number; ink: number }
type Segment = { path: Edge[]; rank: number }
type Template = {
  fontId?: number
  ch: string
  ratio: number
  length: number
  theta: number
  ox: number
  oy: number
  profile: number[]
  weight: number
  scatter: number
}
const distance = (a: Point, b: Point) => Math.hypot(b.x - a.x, b.y - a.y)
const bins = 14
// Compute a baseline, thickness and bend from the measured glyph after
// stretching it, rather than treating every character as a horizontal bar.
export function templates(masks: Primitive[]) {
  const results: Template[] = []
  for (const m of masks) {
    if (!m.stroke || !m.ch) continue
    const coords: Point[] = []
    for (let i = 0; i < m.mask.length; i++)
      if (m.mask[i]) coords.push({ x: ((i % 96) + 0.5) / 96 - 0.5, y: (Math.floor(i / 96) + 0.5) / 96 - 0.5 })
    if (coords.length < 12) continue
    for (const ratio of [
      0.15, 0.22, 0.32, 0.46, 0.65, 0.83, 1, 1.3, 1.7, 2.3, 3.2, 4.6, 6.5, 9, 13, 18, 26, 40,
    ]) {
      let xx = 0,
        yy = 0,
        xy = 0,
        x0 = 0,
        y0 = 0
      for (const { x, y } of coords) {
        x0 += x * ratio
        y0 += y
      }
      x0 /= coords.length
      y0 /= coords.length
      for (const p of coords) {
        const x = p.x * ratio - x0,
          y = p.y - y0
        xx += x * x
        yy += y * y
        xy += x * y
      }
      const theta = 0.5 * Math.atan2(2 * xy, xx - yy),
        c = Math.cos(theta),
        s = Math.sin(theta)
      const uv = coords.map(({ x, y }) => ({ u: x * ratio * c + y * s, v: y * c - x * ratio * s }))
      let lo = Infinity,
        hi = -Infinity
      for (const { u } of uv) {
        lo = Math.min(lo, u)
        hi = Math.max(hi, u)
      }
      const length = hi - lo
      if (length < 0.06) continue
      const sum = new Float64Array(bins),
        count = new Float64Array(bins),
        sq = new Float64Array(bins)
      for (const { u, v } of uv) {
        const k = Math.min(bins - 1, Math.floor(((u - lo) / length) * bins))
        sum[k] += v
        count[k]++
        sq[k] += v * v
      }
      const profile = Array.from(sum, (v, i) => v / Math.max(1, count[i]) / length)
      let scatter = 0
      for (let i = 0; i < bins; i++) {
        if (!count[i]) profile[i] = profile[i - 1] ?? 0
        else scatter += Math.sqrt(Math.max(0, sq[i] / count[i] - (sum[i] / count[i]) ** 2)) / length / bins
      }
      results.push({
        ch: m.ch,
        fontId: m.fontId,
        ratio,
        length,
        theta,
        ox: (lo + hi) * 0.5 * c,
        oy: (lo + hi) * 0.5 * s,
        profile,
        scatter,
        weight: (coords.length * ratio) / (96 * 96 * length * length),
      })
    }
  }
  return results
}
export function fitStroke(
  path: Point[],
  library: Template[],
  width: number,
  ink: number,
  alpha: number,
  glyph?: string,
): Placement {
  const start = path[0],
    end = path.at(-1)!,
    dx = end.x - start.x,
    dy = end.y - start.y
  const length = Math.hypot(dx, dy)
  if (length < 1) throw Error('선의 양 끝점을 다르게 지정하세요.')
  const c = dx / length,
    s = dy / length
  const mid = { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 }
  const profile = new Float64Array(bins)
  let j = 0
  const u = (p: Point) => ((p.x - start.x) * c + (p.y - start.y) * s) / length
  const v = (p: Point) => ((p.y - start.y) * c - (p.x - start.x) * s) / length
  for (let i = 0; i < bins; i++) {
    const t = (i + 0.5) / bins
    while (j + 2 < path.length && u(path[j + 1]) < t) j++
    const a = path[j],
      b = path[j + 1]
    profile[i] = v(a) + ((v(b) - v(a)) * (t - u(a))) / Math.max(1e-6, u(b) - u(a))
  }
  const targetWeight = width / length
  let best = Infinity,
    result: Placement | undefined
  for (const g of library) {
    if (glyph && g.ch !== glyph) continue
    if (!glyph && !'一ー─ノ丿しつへく乀亅⌒（）〜СЛгсГЗЭ'.includes(g.ch)) continue
    const h = length / g.length,
      w = h * g.ratio
    if (h < 3 || h > 2040 || w > 5000) continue
    for (const sign of [1, -1]) {
      let diff = 0,
        avg = 0
      for (let i = 0; i < bins; i++) {
        const d = profile[i] - sign * g.profile[sign === 1 ? i : bins - i - 1]
        diff += d * d
        avg += d / bins
      }
      let slopeError = 0
      for (let i = 1; i < bins; i++) {
        const a = sign === 1 ? i : bins - i - 1
        slopeError += (profile[i] - profile[i - 1] - sign * (g.profile[a] - g.profile[a - sign])) ** 2
      }
      const err =
        diff / bins -
        avg * avg +
        (0.45 * slopeError) / bins +
        0.12 * (g.weight - targetWeight) ** 2 +
        0.24 * g.scatter ** 2 +
        0.000002 * Math.abs(Math.log(g.ratio)) +
        0.2 *
          ((sign * g.profile[sign === 1 ? 0 : bins - 1] + avg - profile[0]) ** 2 +
            (sign * g.profile[sign === 1 ? bins - 1 : 0] + avg - profile[bins - 1]) ** 2)
      if (err >= best) continue
      best = err
      const angle = Math.atan2(dy, dx) - g.theta + (sign < 0 ? Math.PI : 0)
      const cos = Math.cos(angle),
        sin = Math.sin(angle)
      result = {
        id: 0,
        ch: g.ch,
        fontId: g.fontId,
        x: mid.x - s * avg * length - (g.ox * cos - g.oy * sin) * h,
        y: mid.y + c * avg * length - (g.ox * sin + g.oy * cos) * h,
        w,
        h,
        r: (angle * 180) / Math.PI,
        ink,
        alpha,
      }
    }
  }
  if (!result) throw Error('이 길이와 글리프로 선을 만들 수 없습니다.')
  return result
}

function segments(data: Target) {
  const { edgePixels: p = data.pixels, edgeWidth: w = data.width, edgeHeight: h = data.height } = data
  const N = w * h,
    mag = new Float32Array(N),
    nx = new Float32Array(N),
    ny = new Float32Array(N)
  const gray = new Float32Array(N)
  for (let i = 0; i < N; i++) gray[i] = 0.299 * p[4 * i] + 0.587 * p[4 * i + 1] + 0.114 * p[4 * i + 2]
  // Sobel with the strongest color channel also catches nearly isoluminant boundaries.
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x
      for (let k = 0; k < 3; k++) {
        const n = 4 * i + k,
          r = 4 * w
        const dx = (p[n - r + 4] - p[n - r - 4] + 2 * (p[n + 4] - p[n - 4]) + p[n + r + 4] - p[n + r - 4]) / 4
        const dy = (p[n + r - 4] - p[n - r - 4] + 2 * (p[n + r] - p[n - r]) + p[n + r + 4] - p[n - r + 4]) / 4
        const strength = Math.sqrt(dx * dx + dy * dy)
        if (strength > mag[i]) {
          mag[i] = strength
          nx[i] = dx / strength
          ny[i] = dy / strength
        }
      }
    }
  const edges = new Map<number, Edge>()
  for (let y = 2; y < h - 2; y++)
    for (let x = 2; x < w - 2; x++) {
      const i = y * w + x,
        m = mag[i]
      if (m < 28) continue
      const sx = Math.round(nx[i]),
        sy = Math.round(ny[i]),
        step = sx + sy * w
      if (m < mag[i - step] || m <= mag[i + step]) continue
      const dark = gray[i - step] < gray[i + step] ? -1 : 1
      let at = i
      for (const j of [i + step * dark, i + step * dark * 2]) if (gray[j] < gray[at]) at = j
      edges.set(i, {
        x: x + 0.5 + nx[i] * dark * 0.42,
        y: y + 0.5 + ny[i] * dark * 0.42,
        tx: -ny[i],
        ty: nx[i],
        strength: m,
        ink: at,
      })
    }
  const density = new Uint32Array((w + 1) * (h + 1))
  const stride = w + 1
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = (y + 1) * stride + x + 1
      density[i] =
        density[i - 1] + density[i - stride] - density[i - stride - 1] + (edges.has(y * w + x) ? 1 : 0)
    }
  function nearby(p: Point) {
    const x = Math.floor(p.x),
      y = Math.floor(p.y)
    const a = Math.max(0, x - 14),
      b = Math.min(w, x + 15),
      u = Math.max(0, y - 14) * stride,
      v = Math.min(h, y + 15) * stride
    return density[v + b] - density[v + a] - density[u + b] + density[u + a]
  }
  const lines: Segment[] = []
  const follow = (first: Edge, dir: number) => {
    const path: Edge[] = []
    let last = first,
      tx = dir * last.tx,
      ty = dir * last.ty
    for (let k = 0; k < 400; k++) {
      let score = 0,
        chosen = -1
      for (let y = -2; y <= 2; y++)
        for (let x = -2; x <= 2; x++) {
          const idx = (Math.floor(last.y) + y) * w + Math.floor(last.x) + x
          const n = edges.get(idx)
          if (!n) continue
          const d = distance(last, n)
          if (d < 0.3 || d > 2.65) continue
          const forward = ((n.x - last.x) * tx + (n.y - last.y) * ty) / d
          const continuity = Math.abs(n.tx * tx + n.ty * ty)
          if (forward < 0.44 || continuity < 0.53) continue
          const value = forward + continuity - 0.35 * d + 0.0008 * n.strength
          if (value > score) {
            score = value
            chosen = idx
          }
        }
      const next = edges.get(chosen)
      if (!next) break
      edges.delete(chosen)
      const sign = next.tx * tx + next.ty * ty < 0 ? -1 : 1
      tx = sign * next.tx
      ty = sign * next.ty
      last = next
      path.push(last)
    }
    return path
  }
  function split(path: Edge[]) {
    if (path.length < 4) return
    const a = path[0],
      b = path.at(-1)!,
      len = distance(a, b)
    let far = 0,
      at = 0,
      total = 0
    for (let i = 0; i < path.length; i++) {
      const q = path[i]
      total += q.strength
      if (i < 2 || i > path.length - 3) continue
      const d =
        len < 1 ? distance(a, q) : Math.abs((q.x - a.x) * (b.y - a.y) - (q.y - a.y) * (b.x - a.x)) / len
      if (d > far) {
        far = d
        at = i
      }
    }
    if (path.length >= 8 && (len > 125 || far > Math.max(1.7, len * 0.13) || len < path.length * 0.56)) {
      const cut = at >= 3 && at < path.length - 3 && far > 1.7 ? at : path.length >> 1
      split(path.slice(0, cut + 1))
      split(path.slice(cut))
      return
    }
    if (len < 3.2) return
    const context = nearby(path[path.length >> 1])
    const mid = path[path.length >> 1],
      scale = (data.width * data.scale) / w
    lines.push({
      path,
      rank:
        priority(data.focus, mid.x * scale, mid.y * scale) *
        Math.pow(len, 0.62) *
        (total / path.length) ** 0.95 *
        (0.75 + Math.min(context, 155) / 130),
    })
  }
  for (const [idx, e] of [...edges].sort((a, b) => b[1].strength - a[1].strength)) {
    if (!edges.delete(idx)) continue
    split([...follow(e, -1).reverse(), e, ...follow(e, 1)])
  }
  return lines.sort((a, b) => b.rank - a.rank)
}

export function traceContours(data: Target, budget: number): Placement[] {
  if (!budget) return []
  const lib = templates(data.primitives)
  if (!lib.length) return []
  const w = data.edgeWidth ?? data.width,
    h = data.edgeHeight ?? data.height,
    p = data.edgePixels ?? data.pixels
  const scale = (data.width * data.scale) / w
  const used = new Uint8Array(w * h),
    results: Placement[] = []
  for (const seg of segments(data)) {
    let path = seg.path
    const taken = (q: Point) => used[Math.floor(q.y) * w + Math.floor(q.x)]
    // Overlapping ends of adjacent segments should meet without dropping the
    // entire short curve between them.
    let first = path.findIndex((q) => !taken(q)),
      last = path.findLastIndex((q) => !taken(q))
    if (first < 0 || last - first < 1) continue
    path = path.slice(Math.max(0, first - 3), last + 4)

    let covered = 0,
      r = 0,
      g = 0,
      b = 0,
      contrast = 0
    for (const q of path) {
      covered += used[Math.floor(q.y) * w + Math.floor(q.x)]
      r += p[q.ink * 4]
      g += p[q.ink * 4 + 1]
      b += p[q.ink * 4 + 2]
      contrast += q.strength
    }
    if (covered > path.length * 0.72) continue
    r /= path.length
    g /= path.length
    b /= path.length
    contrast /= path.length
    let min = Infinity,
      ink = 1
    for (const c of data.palette) {
      const score = (c.r - r * 0.81) ** 2 + (c.g - g * 0.81) ** 2 + (c.b - b * 0.81) ** 2
      if (score < min) {
        min = score
        ink = c.id
      }
    }
    // Collapse the two sides of a narrow dark stroke onto its centerline.
    const points = path.map((q) => {
      const ix = Math.floor(q.x),
        iy = Math.floor(q.y),
        u = q.ty,
        v = -q.tx
      const lum = (d: number) => {
        const x = Math.round(ix + d * u),
          y = Math.round(iy + d * v)
        if (x < 0 || x >= w || y < 0 || y >= h) return 255
        const pos = (y * w + x) * 4
        return (p[pos] + 2 * p[pos + 1] + p[pos + 2]) * 0.25
      }
      const sign = lum(-1) < lum(1) ? -1 : 1
      let trough = lum(sign),
        offset = 0
      for (let j = 2; j <= 5; j++) {
        const l = lum(j * sign)
        if (l - trough > 45 && lum(-sign) - trough > 45) {
          offset = (j - 1) * 0.5 * sign
          break
        }
        trough = Math.min(trough, l)
      }
      return { x: (q.x + offset * u) * scale, y: (q.y + offset * v) * scale }
    })
    if (distance(points[0], points.at(-1)!) < 3) continue
    const width = Math.max(3.2, Math.min(8.5, scale * (0.95 + contrast / 180)))
    const a = points[0],
      z = points.at(-1)!,
      d = distance(a, z)
    const extra = Math.min(2.8, d * 0.05)
    const ex = ((z.x - a.x) * extra) / d,
      ey = ((z.y - a.y) * extra) / d
    a.x -= ex
    a.y -= ey
    z.x += ex
    z.y += ey
    try {
      results.push(fitStroke(points, lib, width, ink, Math.min(1, 0.53 + contrast / 350)))
    } catch (e) {
      console.warn('윤곽 획 생략', e)
      continue
    }
    for (const q of path)
      for (let dy = -4; dy <= 4; dy++)
        for (let dx = -4; dx <= 4; dx++) {
          if (dx * dx + dy * dy <= 16) used[(Math.floor(q.y) + dy) * w + Math.floor(q.x) + dx] = 1
        }
    if (results.length >= budget) break
  }
  return results
}
