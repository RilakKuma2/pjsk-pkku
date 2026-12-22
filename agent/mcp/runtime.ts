import { requireFont, installMeasured } from '../src/fontData'
import { createCanvas, loadImage } from '@napi-rs/canvas'
import { readFileSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'
import { setCanvasFactory } from '../src/canvas'
import { W, H, type Layer, DEFAULT_BUDGET } from '../src/model'
import { primitives, toLayer } from '../src/primitives'
import { templates, fitStroke, type Point, type Focus } from '../src/contours'
import { render } from '../src/renderer'
import { target } from '../src/target'
import { optimize, type Update } from '../src/optimizer'

export const root = fileURLToPath(new URL('../', import.meta.url))
export const dir = resolve(root, process.env.PKKU_TEST === '1' ? 'temptest/mcp' : 'local/mcp')
setCanvasFactory((w, h) => createCanvas(w, h) as unknown as HTMLCanvasElement)
export const available: number[] = []
const atlasPath = resolve(root, 'local/calibration/jp1/atlas.json')
if (existsSync(atlasPath)) {
  try {
    installMeasured(
      JSON.parse(readFileSync(atlasPath, 'utf8')),
      process.env.PKKU_MEASURED_MODE === 'capture' ? 'capture' : 'reference',
    )
    available.unshift(1)
  } catch (error) {
    console.error('실측 파일 오류', String(error))
  }
}
const libraries = new Map<number, ReturnType<typeof templates>>()
export function stroke(path: Point[], width = 6, ink = 1, alpha = 1, glyph?: string, fontId = 1) {
  requireFont(fontId)
  let glyphs = libraries.get(fontId)
  if (!glyphs) {
    glyphs = templates(primitives(false, true, fontId))
    libraries.set(fontId, glyphs)
  }
  return toLayer(fitStroke(path, glyphs, width, ink, alpha, glyph))
}
export function picture(layers: Layer[], width = 915) {
  const canvas = createCanvas(width, Math.ceil((width * H) / W))
  const result = render(canvas as unknown as HTMLCanvasElement, layers)
  return { png: canvas.toBuffer('image/png'), missing: result.missing }
}
export async function reference(bytes: Buffer, cover = false) {
  const img = await loadImage(bytes)
  const src = createCanvas(W, H),
    ctx = src.getContext('2d')
  const factor = (cover ? Math.max : Math.min)(W / img.width, H / img.height)
  const w = img.width * factor,
    h = img.height * factor
  ctx.fillStyle = 'white'
  ctx.fillRect(0, 0, W, H)
  ctx.drawImage(img, (W - w) / 2, (H - h) / 2, w, h)
  return src
}
export async function convert(
  bytes: Buffer,
  budget = DEFAULT_BUDGET,
  outline = 0.45,
  detail = true,
  cover = false,
  focus?: Focus,
  fontId = 1,
) {
  const src = await reference(bytes, cover)
  if (outline > 0 || detail) requireFont(fontId)
  const job = target(src as unknown as CanvasImageSource, budget, outline, detail, 42, fontId)
  if (!job.primitives.length) throw Error('그리기에 사용할 도형이나 글자가 없습니다.')
  job.focus = focus
  let output!: Update
  optimize(job, (r) => {
    output = r
  })
  return { layers: output.layers.map(toLayer), lines: output.contourCount }
}
