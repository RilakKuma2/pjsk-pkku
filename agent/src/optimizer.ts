import { MAX } from './limits'
import { traceContours, priority, type Focus } from './contours'
export type Primitive = { fontId?: number; stroke?: boolean; id: number; ch?: string; mask: Uint8Array }
export type Placement = {
  fontId?: number
  id: number
  ch?: string
  x: number
  y: number
  w: number
  h: number
  r: number
  ink: number
  alpha: number
}
const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x))
// RGB error is measured on the composited page. For each palette color the
// least-squares alpha is the projection of the residual on (color - canvas).

export type Target = {
  focus?: Focus
  edgePixels?: Uint8ClampedArray
  edgeWidth?: number
  edgeHeight?: number
  outline?: number
  pixels: Uint8ClampedArray
  width: number
  height: number
  budget: number
  seed: number
  scale: number
  primitives: Primitive[]
  palette: { id: number; r: number; g: number; b: number }[]
}
export type Update = { layers: Placement[]; rmse: number; done: boolean; contourCount: number }
type Candidate = { x: number; y: number; w: number; h: number; r: number; id: number }
export function optimize(target: Target, report: (v: Update) => void) {
  let { pixels, width, height, budget, seed, scale, palette } = target
  budget = clamp(Math.floor(budget), 1, MAX)
  const ratio = clamp(target.outline ?? 0.45, 0, 1)
  const contours = traceContours(target, Math.min(budget, Math.round(budget * ratio)))
  const primitives = target.primitives.filter((p) => !p.stroke)
  const N = width * height,
    goal = new Float32Array(3 * N),
    canvas = new Float32Array(3 * N).fill(255)
  const rand = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296
  const min = 66 / scale
  const square = primitives.findIndex((p) => p.id === 3)
  const sample = () => Math.floor(rand() * primitives.length)
  const minimum = (id: number) => (primitives[id]?.ch ? Math.max(1.8, 12 / scale) : min)
  const layers: Placement[] = []
  let error = 0
  const weights = new Float32Array(N)
  for (let i = 0; i < N; i++)
    weights[i] = priority(target.focus, ((i % width) + 0.5) * scale, (Math.floor(i / width) + 0.5) * scale)
  // A dark contour will be composited on top of these fills. Downweight
  // pixels it already covers so the fill solver doesn't paint the line twice.
  const masks = new Map(target.primitives.filter((p) => p.stroke).map((p) => [p.ch, p.mask]))
  for (const l of contours) {
    const mask = masks.get(l.ch)
    if (!mask) continue
    const c = Math.cos((l.r * Math.PI) / 180),
      s = Math.sin((l.r * Math.PI) / 180)
    const dx = (Math.abs(c) * l.w + Math.abs(s) * l.h) * 0.5,
      dy = (Math.abs(s) * l.w + Math.abs(c) * l.h) * 0.5
    for (let j = Math.max(0, Math.floor((l.y - dy) / scale)); j < Math.min(height, (l.y + dy) / scale); j++)
      for (
        let i = Math.max(0, Math.floor((l.x - dx) / scale));
        i < Math.min(width, (l.x + dx) / scale);
        i++
      ) {
        const x = (i + 0.5) * scale - l.x,
          y = (j + 0.5) * scale - l.y
        const u = Math.floor(96 * ((x * c + y * s) / l.w + 0.5)),
          v = Math.floor(96 * ((y * c - x * s) / l.h + 0.5))
        if (u >= 0 && u < 96 && v >= 0 && v < 96 && mask[v * 96 + u])
          weights[j * width + i] *= 1 - 0.95 * l.alpha
      }
  }
  for (let i = 0; i < N; i++)
    for (let j = 0; j < 3; j++) {
      const a = pixels[4 * i + 3] / 255
      const val = (goal[3 * i + j] = 255 * (1 - a) + pixels[4 * i + j] * a)
      error += weights[i] * (val - 255) ** 2
    }
  function score(t: Candidate, apply = false) {
    const c = Math.cos(t.r),
      s = Math.sin(t.r)
    const a = t.w / 2,
      b = t.h / 2,
      dx = Math.abs(c) * a + Math.abs(s) * b,
      dy = Math.abs(c) * b + Math.abs(s) * a
    let count = 0,
      sr = 0,
      sg = 0,
      sb = 0,
      energy = 0,
      dr = 0,
      dg = 0,
      db = 0,
      dot = 0
    const points: number[] = []
    const resource = primitives[t.id]
    if (!resource || Math.min(t.w, t.h) < minimum(t.id)) return 0
    if (resource.ch && (Math.max(t.w, t.h) * scale > 130 || t.w / t.h > 8)) return 0
    const x1 = Math.min(width, t.x + dx),
      y1 = Math.min(height, t.y + dy)
    for (let y = Math.max(0, Math.floor(t.y - dy)); y < y1; y++)
      for (let x = Math.max(0, Math.floor(t.x - dx)); x < x1; x++) {
        const u = ((x + 0.5 - t.x) * c + (y + 0.5 - t.y) * s) / a,
          v = ((y + 0.5 - t.y) * c - (x + 0.5 - t.x) * s) / b
        if (
          Math.abs(v) >= 1 ||
          Math.abs(u) >= 1 ||
          !resource.mask[Math.floor((v + 1) * 48) * 96 + Math.floor((u + 1) * 48)]
        )
          continue
        const i = (y * width + x) * 3
        if (apply) points.push(i)
        const r = canvas[i],
          g = canvas[i + 1],
          b0 = canvas[i + 2],
          er = goal[i] - r,
          eg = goal[i + 1] - g,
          eb = goal[i + 2] - b0
        const weight = weights[y * width + x]
        count += weight
        sr += weight * r
        sg += weight * g
        sb += weight * b0
        energy += weight * (r * r + g * g + b0 * b0)
        dr += weight * er
        dg += weight * eg
        db += weight * eb
        dot += weight * (r * er + g * eg + b0 * eb)
      }
    let best = 0,
      alpha = 0,
      ink = palette[0]
    for (const p of palette) {
      const A = count * (p.r * p.r + p.g * p.g + p.b * p.b) + energy - 2 * (sr * p.r + sg * p.g + sb * p.b)
      const B = dr * p.r + dg * p.g + db * p.b - dot
      if (A <= 0 || B <= 0) continue
      const q = Math.round(clamp(B / A, 0, 1) * 100) / 100,
        gain = q * (2 * B - q * A)
      if (gain > best) {
        best = gain
        alpha = q
        ink = p
      }
    }
    if (apply && best > 0) {
      for (const i of points) {
        canvas[i] += alpha * (ink.r - canvas[i])
        canvas[i + 1] += alpha * (ink.g - canvas[i + 1])
        canvas[i + 2] += alpha * (ink.b - canvas[i + 2])
      }
      layers.push({
        id: resource.id,
        ch: resource.ch,
        fontId: resource.fontId,
        x: t.x * scale,
        y: t.y * scale,
        w: t.w * scale,
        h: t.h * scale,
        r: (t.r * 180) / Math.PI,
        ink: ink.id,
        alpha,
      })
      error -= best
    }
    return best
  }
  function focus() {
    let max = -1,
      at = 0
    for (let i = 0; i < 20; i++) {
      const p = Math.floor(rand() * N),
        j = p * 3
      const e =
        (goal[j] - canvas[j]) ** 2 + (goal[j + 1] - canvas[j + 1]) ** 2 + (goal[j + 2] - canvas[j + 2]) ** 2
      if (e * weights[p] > max) {
        max = e * weights[p]
        at = p
      }
    }
    return { x: (at % width) + 0.5, y: Math.floor(at / width) + 0.5 }
  }
  function emit(done: boolean) {
    report({
      layers: [...layers, ...contours],
      contourCount: contours.length,
      rmse: Math.sqrt(Math.max(0, error) / (3 * N)),
      done,
    })
  }
  if (contours.length) emit(false)
  const fills = ratio === 1 ? 0 : budget - contours.length
  for (let i = 0; i < fills && primitives.length; i++) {
    let winner: Candidate = {
      x: width / 2,
      y: height / 2,
      w: width * 1.17,
      h: height * 1.17,
      r: 0,
      id: square,
    }
    let gain = score(winner)
    const span = Math.max(min * 2, width / Math.sqrt(i + 1))
    for (let j = 0; j < 200; j++) {
      const id = rand() < 0.23 && square >= 0 ? square : sample()
      const floor = minimum(id),
        range = primitives[id].ch ? 11 : span
      const candidate = {
        ...focus(),
        w: floor + rand() ** 2 * range,
        h: floor + rand() ** 2 * range,
        r: rand() < 0.45 ? 0 : rand() * Math.PI * 2,
        id,
      }
      const value = score(candidate)
      if (value > gain) {
        winner = candidate
        gain = value
      }
    }
    for (let j = 0; j < 115; j++) {
      const next: Candidate = { ...winner },
        k = (1 - j / 120) * (0.5 - rand())
      switch (Math.floor(rand() * 6)) {
        case 0:
          next.x += next.w * k
          break
        case 1:
          next.y += next.h * k
          break
        case 2:
          next.w = clamp(next.w * (1 + k), minimum(next.id), width * 2)
          break
        case 3:
          next.h = clamp(next.h * (1 + k), minimum(next.id), height * 2)
          break
        case 4:
          next.r += k
          break
        case 5:
          next.id = sample()
      }
      const value = score(next)
      if (value > gain) {
        winner = next
        gain = value
      }
    }
    if (gain <= 0) break
    score(winner, true)
    if (i % 6 === 0) emit(false)
  }
  emit(true)
}
