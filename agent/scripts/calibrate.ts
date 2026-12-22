import { createCanvas, loadImage } from '@napi-rs/canvas'
import { readFileSync, writeFileSync, renameSync, existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import plan from './adb/probes.json' with { type: 'json' }
import { distances } from '../src/distance'
import { fileName, glyphProbes, isLegacyPlan, supportedPlan } from './adb/probePlan'
import { grid, decodeAtlas, fittedAdvance, validAdvance, type Atlas, type Sample } from '../src/measured'
import { textPadding } from '../src/text'

const root = fileURLToPath(new URL('../', import.meta.url))
export const defaultDir = resolve(root, 'local/calibration/jp1')
const W = 1600,
  H = 712,
  unit = W / 1830,
  em = plan.size * 2,
  zoom = (em * unit) / 75,
  fullStep = (em + plan.gap) * unit
const center = W / 2 - textPadding * unit
export async function pixels(path: string) {
  const img = await loadImage(readFileSync(path))
  if (img.width !== W || img.height !== H) throw Error('1600×712 캔버스 필요')
  const ctx = createCanvas(W, H).getContext('2d')
  ctx.drawImage(img, 0, 0)
  return ctx.getImageData(0, 0, W, H).data
}
function extract(pixels: Uint8ClampedArray, ch: string): Sample {
  // Four cells: duplicate for advance, italic, then a quarter turn (-90° in screen coordinates).
  const alpha = (x: number, y: number) =>
    x < 0 || x >= W || y < 5 || y >= H - 5
      ? 0
      : Math.min(1, Math.max(0, (255 - pixels[(y * W + x) * 4]) / 187))
  // U has four connected silhouettes. Locate the gaps from the ink projection
  // so proportional spacing is measured from the capture, never from a font file.
  const gaps: number[] = []
  if (ch === 'U') {
    let lastInk = -1
    for (let x = 4; x < W - 4; x++) {
      let hits = 0
      for (let y = 12; y < H - 12 && hits < 3; y++) if (alpha(x, y) > 0.5) hits++
      if (hits < 3) continue
      if (lastInk >= 0 && x - lastInk > 10) gaps.push(Math.round((lastInk + x) / 2))
      lastInk = x
    }
    if (gaps.length !== 3) throw Error('U 네 칸을 구분할 수 없습니다.')
  }
  // A left-half block leans into the preceding cell. Split in whitespace, not at the nominal pen.
  const bounds = [4]
  for (let i = 1; i < 4; i++) {
    const edge = gaps[i - 1] ?? Math.round(center + (i - 2) * fullStep)
    let cut = -1
    for (let d = 0; d < fullStep * 0.27 && cut < 0; d++)
      for (const x of [edge - d, edge + d]) {
        let clear = true
        for (let y = 12; y < H - 12; y++)
          if (alpha(x, y) > 0.02) {
            clear = false
            break
          }
        if (clear) {
          cut = x
          break
        }
      }
    if (cut < 0) throw Error('획이 인접한 칸과 겹칩니다.')
    bounds.push(cut)
  }
  bounds.push(W - 4)
  const cells = Array.from({ length: 4 }, (_, i) => {
    let mass = 0,
      mx = 0,
      my = 0,
      left = W,
      right = 0,
      top = H,
      bottom = 0
    for (let y = 12; y < H - 12; y++)
      for (let x = bounds[i]; x < bounds[i + 1]; x++) {
        const a = alpha(x, y)
        if (!a) continue
        mass += a
        mx += (x + 0.5) * a
        my += (y + 0.5) * a
        if (a > 0.5) {
          left = Math.min(left, x)
          right = Math.max(right, x + 1)
          top = Math.min(top, y)
          bottom = Math.max(bottom, y + 1)
        }
      }
    if (mass < 100 || right <= left || bottom <= top) throw Error('빈 칸 ' + i)
    return { mass, x: mx / mass, y: my / mass, left, right, top, bottom }
  })
  const [a, b, it, rot] = cells
  const width = ((b.x - a.x) / unit - plan.gap) / em
  if (
    !validAdvance(ch, width) ||
    Math.abs(b.mass / a.mass - 1) > 0.04 ||
    Math.abs(a.y - b.y) > 2 ||
    Math.abs(rot.mass / a.mass - 1) > 0.12 ||
    Math.abs(it.mass / a.mass - 1) > 0.15
  )
    throw Error('중복 획 또는 변형 검사 실패 ' + width.toFixed(3))
  const advance = fittedAdvance(ch, width)
  const step = ch === 'U' ? b.x - a.x : fullStep
  const mid = center - 1.5 * step
  const x = (a.left + a.right) / 2,
    y = (a.top + a.bottom) / 2
  const cx = (x - mid) / zoom + 37.5 * advance,
    cy = (y - H / 2) / zoom - 28.5
  // The game silhouette is already dilated and thresholded. Keep a further
  // 1 pt on each edge for the optical margin used by fitGlyph at 75 pt.
  const w = Math.ceil((a.right - a.left) / zoom) + 12,
    h = Math.ceil((a.bottom - a.top) / zoom) + 12
  // Displacement of the ink centroid under a quarter turn = (R-I) * (centroid-pivot).
  const dx = (rot.x - a.x - 3 * step) / zoom,
    dy = (rot.y - a.y) / zoom
  const pivotX = -(dx + dy) / 2 - (a.x - x) / zoom,
    pivotY = (dx - dy) / 2 - (a.y - y) / zoom
  const italicOrigin = ((it.x - a.x - 2 * step) / 0.35 + a.y - y) / zoom
  // Estimate signed edge position from the visible fill and the zero-width TMP underlay.
  const sw = w * grid,
    sh = h * grid
  const inside = new Float32Array(sw * sh),
    outside = new Float32Array(sw * sh)
  function at(u: number, v: number) {
    const i = Math.floor(u - 0.5),
      j = Math.floor(v - 0.5),
      fx = u - i - 0.5,
      fy = v - j - 0.5
    return (
      (1 - fy) * ((1 - fx) * alpha(i, j) + fx * alpha(i + 1, j)) +
      fy * ((1 - fx) * alpha(i, j + 1) + fx * alpha(i + 1, j + 1))
    )
  }
  for (let j = 0; j < sh; j++)
    for (let i = 0; i < sw; i++) {
      const sx = x + ((i + 0.5 - sw / 2) * zoom) / grid,
        sy = y + ((j + 0.5 - sh / 2) * zoom) / grid
      const coverage = (at(sx, sy) + at(sx + (b.x - a.x), sy)) / 2
      const k = j * sw + i
      inside[k] = coverage >= 0.999 ? 1e8 : Math.max(0, coverage - 0.5) ** 2
      outside[k] = coverage <= 0.001 ? 1e8 : Math.max(0, 0.5 - coverage) ** 2
    }
  distances(inside, sw, sh)
  distances(outside, sw, sh)
  const buffer = Buffer.alloc(sw * sh)
  for (let k = 0; k < buffer.length; k++) {
    const d = (Math.sqrt(inside[k]) - Math.sqrt(outside[k])) / grid
    buffer[k] = Math.max(0, Math.min(255, Math.round(128 + 40 * (d - 0.08))))
  }
  return {
    ch,
    w,
    h,
    cx,
    cy,
    advance,
    measuredAdvance: width,
    pivotX,
    pivotY,
    italicOrigin,
    sdf: buffer.toString('base64'),
  }
}
export async function measure(dir: string) {
  const session = JSON.parse(readFileSync(resolve(dir, 'session.json'), 'utf8'))
  if (!supportedPlan(session.plan) || session.screen?.join('/') !== '1920/1080/240')
    throw Error('측정 조건 또는 버전이 다릅니다.')
  const atlas: Atlas = { format: 'pkku-measured-1', version: session.version, samples: [] }
  const failed: number[] = []
  const legacy = isLegacyPlan(session.plan)
  for (const { n, ch } of glyphProbes) {
    const name = fileName(n)
    if (legacy && ch === 'U' && !existsSync(resolve(dir, name))) continue
    try {
      const row = extract(await pixels(resolve(dir, name)), ch)
      atlas.samples.push(row)
    } catch (e) {
      failed.push(n)
      if (existsSync(resolve(dir, name))) console.error(name, ch, String(e))
    }
  }
  if (failed.length) throw Error('재측정 필요 ' + failed.join(', '))
  decodeAtlas(atlas)
  const path = resolve(dir, 'atlas.json'),
    tmp = path + '.' + process.pid + '.tmp'
  writeFileSync(tmp, JSON.stringify(atlas), { mode: 0o600, flag: 'wx' })
  renameSync(tmp, path)
  if (legacy && atlas.samples.length === glyphProbes.length) {
    const manifest = resolve(dir, 'session.json')
    const next = manifest + '.' + process.pid + '.tmp'
    writeFileSync(next, JSON.stringify({ ...session, plan }, null, 2), { mode: 0o600, flag: 'wx' })
    renameSync(next, manifest)
  }
  console.log('측정 완료', atlas.samples.length, path)
  return atlas
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  await measure(resolve(process.argv[2] ?? defaultDir))
