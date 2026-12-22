import { createHash } from 'node:crypto'
import { readFileSync, readdirSync, mkdirSync } from 'node:fs'
import { join, parse } from 'node:path'
import { createCanvas, loadImage } from '@napi-rs/canvas'
import { angle, colors, dimensions, H, MAX, title, unpack, W, type Layer } from '../src/model'
import { parsePlan } from '../src/plan'
import type { Collection, Source, Sprite, Step, Work } from '../src/guide/bookTypes'

const hash = (b: string | Buffer) => createHash('sha256').update(b).digest('hex').slice(0, 16)
const slot = (id = 1) => Math.max(1, colors.findIndex((c) => c.id === id) + 1)
const round = (v: number) => Math.round(v * 100) / 100
function props(l: Layer) {
  const { position: p, scale } = l.objectData
  const settings: string[] = []
  const rot = round(angle(l.objectData))
  if (l.kind === 'texts') {
    settings.push(
      '폰트 ' +
        l.fontId +
        ' · 크기 ' +
        l.size +
        ' · ' +
        (l.type === 513 ? '왼쪽' : l.type === 516 ? '오른쪽' : '가운데') +
        ' 정렬 · 줄 간격 ' +
        l.lineSpacing,
    )
    if (l.colorId !== 1) settings.push('글자색 ' + slot(l.colorId) + '번째')
  } else {
    const [w, h] = dimensions(l)
    settings.push(
      '도형 ' + l.id + ' · 색 ' + slot(l.colorId) + '번째 · 불투명도 ' + round((l.alpha ?? 1) * 100) + '%',
    )
    settings.push('너비 ' + round(w * Math.abs(scale.x)) + ' · 높이 ' + round(h * Math.abs(scale.y)))
  }
  if (p.x || p.y || rot || l.kind === 'shapes' || scale.x !== 1 || scale.y !== 1) {
    settings.push('중앙 기준 X ' + round(p.x) + ' · Y ' + round(p.y) + ' · 회전 ' + rot + '°')
    if (l.kind === 'texts') settings.push('배율 ' + round(scale.x) + ' × ' + round(scale.y))
  }
  if (!l.objectData.visible) settings.push('숨긴 레이어')
  return { settings, outline: { index: slot(l.outlineColorId), size: round((l.outlineSize ?? 0) * 100) } }
}

function parseBook(raw: string) {
  const data = raw.match(/<script\b[^>]*\bid=["']data["'][^>]*>([\s\S]*?)<\/script>/i)
  if (!data) return JSON.parse(raw)
  const rec = raw.match(/<script\b[^>]*\bid=["']recommended["'][^>]*>([\s\S]*?)<\/script>/i)
  return { ...JSON.parse(data[1]), recommended: rec ? JSON.parse(rec[1]) : [] }
}

function imageOnly({ left, top, url }: Sprite): Sprite {
  if (
    !Number.isFinite(left) ||
    !Number.isFinite(top) ||
    typeof url !== 'string' ||
    !/^data:image\/png;base64,iVBORw0KGgo[a-zA-Z0-9+/=]+$/.test(url)
  ) {
    throw Error('레이어에는 내장 PNG만 쓸 수 있습니다.')
  }
  return { left, top, url }
}

async function convert(raw: string, label: string, card?: string): Promise<Source> {
  const data = parseBook(raw)
  if (!Array.isArray(data.steps)) {
    const layers = data.card ? unpack(data.card) : parsePlan(raw)
    if (!layers.length || layers.length > MAX || layers.some((l) => !['texts', 'shapes'].includes(l.kind)))
      throw Error('텍스트와 기본 도형 1~150장만 등록할 수 있습니다.')
    await import('../mcp/runtime')
    const { sprite } = await import('./sprite')
    const steps = layers.map((l, i) => {
      const text = l.kind === 'texts' ? l.text : undefined
      const name = (text === undefined ? title(l) : text.replace(/<[^>]*>/g, '').trim()).slice(0, 40)
      return {
        title: name || '레이어 ' + (i + 1),
        text,
        image: l.objectData.visible ? sprite(l) : null,
        ...props(l),
      }
    })
    return { name: String(data.name || label), width: W, height: H, steps, sections: [], recommended: [] }
  }
  // Only consume the JSON payload. Do not publish arbitrary handbook HTML or adjacent files.
  const layers = card ? parsePlan(card) : []
  if (!data.steps.length || data.steps.length > MAX || (layers.length && layers.length !== data.steps.length))
    throw Error('수첩 레이어 수를 확인하세요.')
  type HandbookStep = Step & {
    shapeLayer?: unknown
    x?: number
    y?: number
    sx?: number
    sy?: number
    deg?: number
  }
  // Older handbooks may contain an approximate shape. Repaint from the original layer.
  const hasShapes = data.steps.some((s: HandbookStep) => s.text == null)
  if (hasShapes) await import('../mcp/runtime')
  const paint = hasShapes ? (await import('./sprite')).sprite : undefined
  const steps: Step[] = data.steps.map((s: HandbookStep, i: number) => {
    const layer = layers[i] ?? (s.shapeLayer ? unpack({ version: 4, shapes: [s.shapeLayer] })[0] : undefined)
    if (!layer && s.text == null)
      throw Error('도형이 포함된 수첩에 같은 버전의 profile.json을 함께 넣어 주세요.')
    if (layer?.kind === 'shapes') {
      if (s.text != null || (data.width ?? W) !== W || (data.height ?? H) !== H)
        throw Error('도형과 수첩의 레이어 또는 화면 크기가 다릅니다.')
      return { title: title(layer), image: layer.objectData.visible ? paint!(layer) : null, ...props(layer) }
    }
    if (layer && (layer.kind === 'texts' ? layer.text !== s.text : layer.kind !== 'shapes'))
      throw Error(i + 1 + '번 수첩과 JSON이 다릅니다.')
    const settings = s.settings?.filter((v) => typeof v === 'string') ?? []
    const match = settings.join(' ').match(/외곽선\s+([\d.]+)%\s*·\s*(\d+)번/)
    const outline = match
      ? { index: slot(+match[2]), size: +match[1] }
      : s.outline && { index: s.outline.index, size: s.outline.size }
    if (outline && !Number.isFinite(outline.size)) throw Error('외곽선 두께를 확인하세요.')
    if (!layer && (s.x || s.y || s.deg || (s.sx ?? 1) !== 1 || (s.sy ?? 1) !== 1)) {
      settings.push(
        '중앙 기준 X ' + round(s.x ?? 0) + ' · Y ' + round(s.y ?? 0) + ' · 회전 ' + round(s.deg ?? 0) + '°',
      )
      settings.push('배율 ' + round(s.sx ?? 1) + ' × ' + round(s.sy ?? 1))
    }
    const base = layer ? props(layer) : { settings, outline }
    return {
      title: String(s.title || '레이어 ' + (i + 1)),
      text: s.text,
      image: s.image ? imageOnly(s.image) : null,
      ...base,
      soft: s.soft ? { index: s.soft.index, image: imageOnly(s.soft.image) } : undefined,
    }
  })
  return {
    name: String(data.name || label),
    steps,
    width: data.width ?? W,
    height: data.height ?? H,
    sections: (data.sections ?? [])
      .filter((s: unknown) => Array.isArray(s) && Number.isInteger(s[0]) && typeof s[1] === 'string')
      .map(([n, title]: [number, string]) => [n, title]),
    recommended: (data.recommended ?? []).filter(Number.isInteger),
  }
}

async function renderCover(source: Source) {
  const { width, height } = source
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width <= 0 ||
    height <= 0 ||
    width > 4096 ||
    height > 4096
  )
    throw Error('잘못된 캔버스 크기')
  const canvas = createCanvas(width, height)
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = 'white'
  ctx.fillRect(0, 0, width, height)
  for (const [i, s] of source.steps.entries()) {
    if (
      (s.text != null && typeof s.text !== 'string') ||
      [s.soft, s.outline].some((r) => r && (!Number.isInteger(r.index) || !colors[r.index - 1]))
    )
      throw Error('잘못된 레이어 정보')
    const pic = source.recommended.includes(i + 1) && s.soft ? s.soft.image : s.image
    if (pic) ctx.drawImage(await loadImage(Buffer.from(pic.url.split(',')[1], 'base64')), pic.left, pic.top)
  }
  const scale = Math.min(720 / width, 720 / height)
  const thumb = createCanvas(Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale)))
  thumb.getContext('2d').drawImage(canvas, 0, 0, thumb.width, thumb.height)
  return thumb.toBuffer('image/png')
}

export async function galleryFiles(
  root = 'output',
  onFailure = () => {
    process.exitCode = 1
  },
) {
  const files = new Map<string, Buffer>()
  const works: Work[] = []
  mkdirSync(root, { recursive: true })
  const entries = readdirSync(root, { withFileTypes: true }).filter((e) => !e.name.startsWith('.'))
  const singles = new Set(entries.filter((e) => e.isFile()).map((e) => e.name))
  for (const e of entries.sort((a, b) => a.name.localeCompare(b.name, 'ko', { numeric: true }))) {
    const folder = e.isDirectory()
    if (!folder && (!e.isFile() || !/\.(json|html)$/i.test(e.name))) continue
    try {
      const label = (folder ? e.name : parse(e.name).name).normalize('NFC')
      const dir = folder ? join(root, e.name) : root
      const names = folder
        ? new Set(
            readdirSync(dir, { withFileTypes: true })
              .filter((d) => d.isFile())
              .map((d) => d.name),
          )
        : singles
      const input = folder ? ['guide.html', 'book.json', 'profile.json'].find((n) => names.has(n)) : e.name
      if (!input) throw Error('수첩이나 도안 JSON이 없습니다.')
      const read = (name: string) => readFileSync(join(dir, name), 'utf8')
      const source = await convert(
        read(input),
        label,
        folder && input !== 'profile.json' && names.has('profile.json') ? read('profile.json') : undefined,
      )
      const cover = await renderCover(source)
      const bytes = Buffer.from(JSON.stringify(source))
      const id = hash(e.name.normalize('NFC'))
      const stem = id + '-' + hash(bytes)
      const work: Work = {
        id,
        name: source.name,
        count: source.steps.length,
        book: stem + '.json',
        preview: stem + '.png',
      }
      const gif = folder ? 'timelapse.gif' : parse(e.name).name + '.gif'
      if (names.has(gif)) {
        const bytes = readFileSync(join(dir, gif))
        if (/^GIF8[79]a/.test(bytes.toString('ascii', 0, 6))) {
          work.gif = id + '-' + hash(bytes) + '.gif'
          files.set('output/' + work.gif, bytes)
        } else console.warn(label, 'GIF 형식 확인 필요')
      }
      files.set('output/' + work.book, bytes)
      files.set('output/' + work.preview, cover)
      works.push(work)
    } catch (err) {
      console.warn('등록 보류 ·', e.name, String(err))
      onFailure()
    }
  }
  const index: Collection = { colors: colors.map((c) => c.colorCode), works }
  files.set('output/index.json', Buffer.from(JSON.stringify(index, null, 2) + '\n'))
  return files
}
