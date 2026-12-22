import { isPasteLayer, pasteAt, pasteLayer, positionedText } from '../src/guide/paste'
import { fitGlyph, fitMark } from '../src/lettering'
import { placementGuide } from '../src/placement'
import { fontReport, requireFont, measured, measuredCharacters, measuredMode } from '../src/fontData'
import { z } from 'zod'
import { encode } from '@msgpack/msgpack'
import { existsSync, readFileSync, readdirSync, lstatSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  MAX,
  DEFAULT_BUDGET,
  color as paletteColor,
  W,
  H,
  angle,
  pack,
  rotation,
  shapeHeight,
  shapes,
  colors,
  fonts,
} from '../src/model'
import { STROKES } from '../src/contours'
import { parsePlan } from '../src/plan'
import { reference, convert, picture, stroke, available, root } from './runtime'
import { list, read, commit, inbox, exportsDir, atomic } from './storage'

export { dir as workDir } from './runtime'

const sourceGuides = existsSync(resolve(root, 'docs/agent/AGENTS.md'))
export const guides = Object.fromEntries(
  ['AGENTS.md', 'drawing.md', 'paste-only.md', 'setup.md', 'calibration.md'].map((name) => {
    const folder = sourceGuides
      ? name === 'setup.md' || name === 'calibration.md'
        ? 'docs'
        : 'docs/agent'
      : '.'
    return [name, resolve(root, folder, name)]
  }),
)

type Response = { result: Record<string, unknown>; image?: Buffer }
type Command = {
  description: string
  schema: z.AnyZodObject
  run: (input: unknown) => Promise<Response>
}
export const commands = new Map<string, Command>()
function define<S extends z.ZodRawShape>(
  name: string,
  { description, inputSchema }: { description: string; inputSchema: S },
  handler: (args: z.output<z.ZodObject<S>>) => Promise<Response>,
) {
  const schema = z.object(inputSchema).strict()
  commands.set(name, { description, schema, run: (input) => handler(schema.parse(input)) })
}

const board = z
  .string()
  .regex(/^[A-Za-z0-9_-]{1,48}$/)
  .default('main')
  .describe('Persistent local board name')
const revision = z.number().int().nonnegative().optional().describe('If supplied, reject stale edits')
const color = z.number().int().min(1).max(33)
const opacity = z.number().min(0).max(1)
const x = z
    .number()
    .min(-W * 2)
    .max(W * 3),
  y = z
    .number()
    .min(-H * 2)
    .max(H * 3)
const deg = z.number().min(-360).max(360)
const point = z.object({ x, y })
const glyph = z
  .string()
  .length(1)
  .refine((g) => STROKES.includes(g), 'Choose a glyph from help')
const style = { colorId: color.optional(), alpha: opacity.optional() }
const outline = { outlineSize: opacity.optional(), outlineColorId: color.optional() }
const shape = z
  .object({
    kind: z.literal('shape'),
    id: z.number().int().min(1).max(11),
    x,
    y,
    w: z.number().min(64).max(12000),
    h: z.number().min(64).max(12000),
    deg: deg.optional(),
    ...style,
    ...outline,
    outlineAlpha: opacity.optional(),
  })
  .strict()
const text = z
  .object({
    kind: z.literal('text'),
    x,
    y,
    text: z.string().min(1).max(60),
    fontId: z.literal(1).optional(),
    size: z.number().min(24).max(96).optional(),
    lineSpacing: z.number().min(-100).max(100).optional(),
    deg: deg.optional(),
    colorId: color.optional(),
    ...outline,
  })
  .strict()
const line = z
  .object({
    kind: z.literal('stroke'),
    from: point,
    to: point,
    control: point.optional().describe('Optional quadratic bezier control'),
    width: z.number().min(1).max(160).optional(),
    glyph: glyph.optional(),
    ...outline,
    fontId: z.literal(1).optional(),
    ...style,
  })
  .strict()
const letter = z
  .object({
    kind: z.literal('glyph'),
    glyph: z.string().min(1).max(2).describe('One printable glyph, e.g. ノ, С, ●, ◢, ■ or a letter.'),
    x,
    y,
    w: z.number().positive().max(6000),
    h: z.number().positive().max(4000),
    fontId: z.literal(1).optional(),
    deg: deg.optional(),
    hex: z
      .string()
      .regex(/^#[0-9a-fA-F]{6}$/)
      .optional()
      .describe('TMP #rrggbb face color'),
    italic: z.number().int().min(-180).max(180).optional(),
    centerInk: z
      .boolean()
      .optional()
      .describe(
        'Set true for new drawings to keep a tilted glyph centred at x/y. Omit to replay earlier recipes.',
      ),
    bold: z.boolean().optional(),
    ...style,
    ...outline,
  })
  .strict()
const mark = z
  .object({
    kind: z.literal('mark'),
    x,
    y,
    w: z.number().min(1).max(W),
    h: z.number().min(1).max(H),
    hex: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  })
  .strict()
const paste = z
  .object({ kind: z.literal('paste'), text: z.string().min(1).max(60), x: x.optional(), y: y.optional() })
  .strict()
const item = z.discriminatedUnion('kind', [paste, shape, text, line, letter, mark])
const budgetOption = z
  .number()
  .int()
  .min(1)
  .max(MAX)
  .optional()
  .describe(
    'Persistent layer target. Default 149. Use the user’s smaller target, or 150 only on explicit request.',
  )
const pasteOption = z
  .boolean()
  .optional()
  .describe('New boards default to font 1, one paste per layer. Set false only for requested manual layouts.')
type Item = z.infer<typeof item>
function make(i: Item, autoOutline: boolean, pasteOnly: boolean) {
  if (i.kind === 'paste') {
    if ((i.x === undefined) !== (i.y === undefined)) throw Error('x와 y를 함께 지정하세요.')
    return i.x === undefined ? pasteLayer(i.text) : pasteAt(i.text, i.x, i.y!)
  }
  if (pasteOnly && i.kind !== 'mark') {
    if (i.kind === 'shape' || i.kind === 'stroke')
      throw Error('기본 모드는 1번 폰트 붙여넣기 전용입니다. paste, glyph, mark로 그리세요.')
    if ((i.fontId ?? 1) !== 1 || i.outlineSize || (i.outlineColorId ?? 1) !== 1 || i.deg)
      throw Error('1번 폰트와 기본 외곽선을 유지하고 회전은 paste 원문에 <rotate>로 지정하세요.')
    const hex = i.colorId && i.colorId !== 1 ? paletteColor(i.colorId) : undefined
    if (i.kind === 'text') {
      if (i.lineSpacing) throw Error('붙여넣기 전용은 줄 간격을 바꿀 수 없습니다.')
      return pasteAt(
        (hex ? '<' + hex + '>' : '') + (i.size ? '<size=' + i.size + '>' : '') + i.text,
        i.x,
        i.y,
      )
    }
    const fitted = fitGlyph({
      ...i,
      centerInk: i.centerInk ?? true,
      outlineColorId: 1,
      hex: i.hex ?? hex ?? (i.alpha !== undefined && i.alpha < 1 ? paletteColor(1) : undefined),
    })
    const source = positionedText(fitted)
    if (!source)
      throw Error('60자 안에 위치와 크기를 넣을 수 없습니다. 더 짧은 paste 원문이나 다른 획을 사용하세요.')
    return pasteLayer(source)
  }
  if (i.kind === 'mark') return fitMark(i)
  if (i.kind === 'glyph') return fitGlyph(i)
  if (i.kind === 'stroke') {
    const { from: a, to: b, control: c } = i
    const points = c
      ? Array.from({ length: 19 }, (_, k) => {
          const t = k / 18,
            s = 1 - t
          return {
            x: a.x * s * s + 2 * c.x * s * t + b.x * t * t,
            y: a.y * s * s + 2 * c.y * s * t + b.y * t * t,
          }
        })
      : [a, b]
    const layer = stroke(points, i.width, i.colorId, i.alpha, i.glyph, i.fontId)
    return { ...layer, outlineSize: i.outlineSize ?? 0, outlineColorId: i.outlineColorId ?? 2 }
  }
  if (i.kind === 'text') requireFont(i.fontId)
  const layer = {
    ...i,
    kind: i.kind === 'shape' ? 'shapes' : 'texts',
    outlineSize: i.outlineSize ?? (i.kind === 'shape' && autoOutline ? 0.3 : 0),
    outlineColorId: i.outlineColorId ?? 1,
  }
  return parsePlan(JSON.stringify({ layers: [layer] }))[0]
}
const isContour = (l: State['layers'][number]) =>
  l.kind === 'texts' &&
  !!l.text &&
  /^(?:<alpha=#[a-f0-9]{2}>)?<size=[\d.]+>(?:<scale=[\d.]+>)?.$/i.test(l.text) &&
  STROKES.includes(l.text.slice(-1))
type State = ReturnType<typeof read>
function preview(name: string, state: State, width = 915, extra: Record<string, unknown> = {}) {
  const { layers, revision } = state
  const { png: bytes, missing } = picture(layers, width)
  const fontWarnings = layers.flatMap((l, index) => {
    if (l.kind !== 'texts') return []
    const r = fontReport(l.fontId ?? 1, l.text ?? '')
    return !r.measured || r.missing ? [{ layer: index + 1, ...r }] : []
  })
  return {
    result: {
      board: name,
      revision,
      count: layers.length,
      budget: state.budget,
      pasteOnly: state.pasteOnly,
      remaining: state.budget - layers.length,
      missing,
      fontWarnings,
      ...extra,
    },
    image: bytes,
  }
}
function current(name: string, rev?: number) {
  const state = read(name)
  if (rev !== undefined && rev !== state.revision) throw Error('Revision mismatch. Run read again.')
  return state
}
const imageName = /^[^/\\\x00-\x1f]{1,180}\.(png|jpe?g|webp)$/i
define(
  'help',
  {
    description: 'List boards, image inbox, canvas, palette, shapes, glyphs, examples and workflow.',
    inputSchema: {
      checkText: z.string().max(240).optional().describe('Check the measured glyphs before drawing.'),
    },
  },
  async ({ checkText }) => ({
    result: {
      canvas: [W, H],
      guides: Object.values(guides),
      onboarding:
        'Check the task and existing setup first. Read setup.md to install only missing dependencies, then resume the task. For an existing guide, share verified phone and desktop links and skip emulator, ADB and calibration. For new drawing setup, JP font 1 calibration is mandatory. If measuredFont1 is missing, tell the user that emulator capture is a one-time initial step and the emulator is no longer needed afterward, then follow calibration.md (detect installed emulators first—if missing, share MuMu Player 12 on Windows or BlueStacks Air on macOS—then automate instance setup, 1920x1080/240dpi, ADB enable/boot, open APKPure in the emulator via ADB, let the user download it, pull and install the downloaded .xapk/.apk automatically via ADB—never use Google Play—and have the user finish the tutorial manually on a new account without account linking) one step at a time and wait for a blank editor before measurement.',
      referenceRequest: {
        when: 'After CLI setup and JP font 1 calibration (measuredFont1 present) for a new reference-based design only. Reuse the current attachment or user-selected file. If missing, ask once and wait. Skip for existing guides, calibration alone or text-only requests.',
        prompt: '준비가 끝났어요. 프꾸로 따라 그릴 원본 이미지를 한 장 올려 주세요.',
        afterSetupTip:
          'If setup and calibration were just completed in this chat, recommend starting a fresh chat with a large model (such as 6.3 Astra) for cleaner context before drawing, while noting they may also attach the image here.',
        next: 'Use only the requested image. Copy it into inbox without overwriting existing files if needed, then call reference with its filename before drawing.',
      },
      maxLayers: MAX,
      defaultBudget: DEFAULT_BUDGET,
      defaultPasteOnly: true,
      explainToUser:
        'Before drawing, explain font 1, one new 文字 and one paste per layer, no dragging. Default 149 leaves one free slot. Offer fewer layers for fewer pastes. Honor the requested budget. Use 150 only on request. Report the final count.',
      origin: 'upper left, x right y down, center positions, clockwise degrees',
      workflow:
        'Use reference and a fresh board. Default draw to paste, glyph or mark, back to front. For portraits, prioritize hair outlines and eyes over clothing and accessories. Review the final paste strings in preview and read. Manual layouts and trace are opt-in. When delivering a finished paste-only design, keep the pure-paste base intact and proactively offer an optional outline-color polish list of about 20 highest-impact layers (keep 枠線サイズ at 0% and change the lower 枠線カラー).',
      boards: list(),
      inbox,
      images: readdirSync(inbox).filter((f) => imageName.test(f)),
      colors: colors.map((c) => [c.id, c.colorCode]),
      shapeSource:
        'Built-in vector geometry. No PNG files required. Small differences from the game are possible.',
      shapes: shapes.slice(1).map((n, i) => [i + 1, n]),
      glyphs: STROKES,
      measuredCharacters: measuredCharacters(),
      withoutFonts:
        'Use mark for solid fills. For detailed paste art, use only the measured glyphs from JP slot 1 screenshots. Do not silently switch to manual shapes.',
      fontGuide:
        'Use font 1 only by default. paste accepts one TMP string up to 60 UTF-16 units with optional x/y for automatic position tags. Use either rotate or scale per glyph. Avoid unsupported glyphs. glyph fits width/height and writes tags. External layer transforms require pasteOnly:false.',
      mark: 'Use {kind:"mark",x:915,y:300,w:220,h:84,hex:"#ccd2c1"} to cover interior seams with a solid rectangle. Paste its text as-is on a new default JP layer. Use mode front to cover prior strokes.',
      gameFontNames: fonts.map((f) => [f.id, f.name]),
      coverage: checkText ? fonts.map((f) => fontReport(f.id, checkText)) : undefined,
      loadedFontIds: available,
      measuredMode,
      measuredFont1: measured(1)
        ? 'JP screenshot calibration, ' + measuredCharacters().length + ' characters. Use coverage and checkText before drawing.'
        : undefined,
      example: [
        { kind: 'mark', x: 915, y: 420, w: 120, h: 65, hex: '#eeddaa' },
        { kind: 'glyph', glyph: '●', x: 915, y: 397, w: 120, h: 90, hex: '#635071' },
        { kind: 'paste', text: '<#352544><size=36><rotate=-15>⌒', x: 915, y: 365 },
      ],
    },
  }),
)
define(
  'draw',
  {
    description:
      'Default: font 1 only, no manual placement. Use paste with a full TMP source or a single tagged glyph plus x/y. glyph and mark generate positioned strings. Preserve bottom-to-top order. For requested manual layouts only, use pasteOnly:false for shape, stroke or transformed text. replace resets the board.',
    inputSchema: {
      board,
      revision,
      budget: budgetOption,
      pasteOnly: pasteOption,
      items: z.array(item).min(1).max(MAX),
      mode: z.enum(['append', 'replace', 'front']).default('append'),
      autoOutline: z.boolean().default(true),
    },
  },
  async ({ board: name, items, mode, autoOutline, revision, budget, pasteOnly }) => {
    const old = current(name, revision),
      next = mode === 'replace' ? [] : [...old.layers]
    const goal = budget ?? old.budget,
      pasteMode = pasteOnly ?? (mode === 'replace' ? true : old.pasteOnly)
    if (next.length + items.length > goal)
      throw Error(
        '목표 ' + goal + '장 초과 · ' + (goal - next.length) + '장 남았습니다. 전체 한계는 150장입니다.',
      )
    const rows = items.map((i, k) => {
      try {
        return make(i, autoOutline, pasteMode)
      } catch (error) {
        throw Error('요청 항목 ' + (k + 1) + ' · ' + String(error))
      }
    })
    if (pasteMode || mode === 'front') next.push(...rows)
    else {
      const idx = next.findIndex(isContour)
      next.splice(idx < 0 ? next.length : idx, 0, ...rows.filter((_, k) => items[k].kind !== 'stroke'))
      next.push(...rows.filter((_, k) => items[k].kind === 'stroke'))
    }
    return preview(name, commit(name, next, old.revision, { budget: goal, pasteOnly: pasteMode }))
  },
)
define(
  'read',
  {
    description:
      'Inspect 1-based layer numbers from back to front, positions, styles and current revision. Use before changing an existing board.',
    inputSchema: {
      board,
      start: z.number().int().min(1).default(1),
      limit: z.number().int().min(1).max(MAX).default(40),
    },
  },
  async ({ board: name, start, limit }) => {
    const { revision, layers, budget, pasteOnly } = read(name)
    return {
      result: {
        board: name,
        revision,
        count: layers.length,
        budget,
        pasteOnly,
        remaining: budget - layers.length,
        layers: layers.slice(start - 1, start - 1 + limit).map(({ objectData: o, ...row }, i) => ({
          number: start + i,
          ...row,
          x: o.position.x + W / 2,
          y: H / 2 - o.position.y,
          deg: angle(o),
          flip: o.scale.x < 0,
          visible: o.visible,
          ...(row.kind === 'shapes'
            ? { w: Math.abs(o.scale.x) * 1024, h: o.scale.y * shapeHeight[row.id!] }
            : { scale: o.scale }),
        })),
      },
    }
  },
)
define(
  'edit',
  {
    description:
      'For paste boards replace the item, remove or reorder it. Change layers in order. 1 is the back. Replace an entire stroke by item or patch position, color, uniform zoom, visibility, flip, order. Removal shifts later indices. Returns updated PNG.',
    inputSchema: {
      board,
      revision,
      budget: budgetOption,
      pasteOnly: pasteOption,
      edits: z
        .array(
          z
            .object({
              number: z.number().int().min(1).max(MAX),
              item: item.optional(),
              remove: z.boolean().optional(),
              moveTo: z.number().int().positive().optional(),
              x: x.optional(),
              y: y.optional(),
              deg: deg.optional(),
              colorId: color.optional(),
              visible: z.boolean().optional(),
              flip: z.boolean().optional(),
              zoom: z.number().min(0.05).max(10).optional(),
            })
            .strict(),
        )
        .min(1)
        .max(MAX),
    },
  },
  async ({ board: name, edits, revision, budget, pasteOnly }) => {
    const old = current(name, revision),
      rows = old.layers
    for (const e of edits) {
      const i = e.number - 1
      if (!rows[i]) throw Error('Unknown layer ' + e.number)
      if (e.remove) {
        rows.splice(i, 1)
        continue
      }
      const l = (rows[i] = e.item ? make(e.item, true, pasteOnly ?? old.pasteOnly) : rows[i])
      const o = l.objectData
      if (e.x !== undefined) o.position.x = e.x - W / 2
      if (e.y !== undefined) o.position.y = H / 2 - e.y
      if (e.deg !== undefined) o.rotation = rotation(e.deg)
      if (e.visible !== undefined) o.visible = e.visible
      if (e.colorId !== undefined) l.colorId = e.colorId
      if (e.flip !== undefined) o.scale.x = Math.abs(o.scale.x) * (e.flip ? -1 : 1)
      if (e.zoom) {
        o.scale.x *= e.zoom
        o.scale.y *= e.zoom
        if (
          l.kind === 'shapes'
            ? Math.abs(o.scale.x) * 1024 < 64 ||
              o.scale.y * shapeHeight[l.id!] < 64 ||
              Math.max(Math.abs(o.scale.x), o.scale.y) > 20
            : Math.max(Math.abs(o.scale.x), o.scale.y) > 2
        )
          throw Error('Zoom outside supported range')
      }
      if (e.moveTo) {
        if (e.moveTo > rows.length) throw Error('moveTo exceeds layer count')
        rows.splice(e.moveTo - 1, 0, ...rows.splice(i, 1))
      }
    }
    return preview(name, commit(name, rows, old.revision, { budget, pasteOnly }))
  },
)
define(
  'preview',
  {
    description: 'Render a PNG preview without opening the browser. Set contoursOnly for the line-art pass.',
    inputSchema: {
      board,
      width: z.number().int().min(256).max(W).default(915),
      contoursOnly: z.boolean().default(false),
    },
  },
  async ({ board: name, width, contoursOnly }) => {
    const state = read(name)
    const count = state.layers.length
    if (contoursOnly) state.layers = state.layers.filter(isContour)
    return preview(name, state, width, {
      count,
      remaining: state.budget - count,
      displayed: state.layers.length,
    })
  },
)
function inputImage(file: string) {
  const path = resolve(inbox, file)
  const stat = lstatSync(path)
  if (!stat.isFile() || stat.size > 30 * 1024 * 1024)
    throw Error('Use a PNG/JPEG/WebP inbox file up to 30 MB.')
  const bytes = readFileSync(path)
  if (!(
    bytes.subarray(0, 4).equals(Buffer.from([137, 80, 78, 71])) ||
    (bytes[0] === 255 && bytes[1] === 216) ||
    bytes.toString('ascii', 8, 12) === 'WEBP'
  ))
    throw Error('Unknown image format')
  return bytes
}
define(
  'reference',
  {
    description:
      'View an inbox image on the same 1830x813 canvas before drawing. Use to choose coordinates, important details or a trace focus. Does not modify any board.',
    inputSchema: { file: z.string().regex(imageName), cover: z.boolean().default(false) },
  },
  async ({ file, cover }) => {
    const image = await reference(inputImage(file), cover)
    return { result: { file, width: W, height: H, cover }, image: image.toBuffer('image/png') }
  },
)
define(
  'trace',
  {
    description:
      'Manual-layout tool. Does not produce a paste-only design. Only use when manual placement is requested. Replace this board by tracing an image from the local inbox listed in help. Trace edges with glyphs first, then fit shapes behind them. outline=1 means pure line art. Returns editable board and PNG.',
    inputSchema: {
      board,
      revision,
      file: z.string().regex(imageName),
      budget: budgetOption,
      outline: opacity.default(0.45),
      detail: z.boolean().default(true),
      cover: z.boolean().default(false),
      fontId: z.literal(1).default(1),
      focus: z
        .object({
          x: z.number().min(0).max(W),
          y: z.number().min(0).max(H),
          radius: z.number().min(30).max(900).default(150),
        })
        .optional()
        .describe('Prioritize contours and colors near this pixel, e.g. a face'),
    },
  },
  async ({ board: name, revision, file, budget, outline, detail, cover, focus, fontId }) => {
    const old = current(name, revision)
    const goal = budget ?? old.budget
    const { layers, lines } = await convert(inputImage(file), goal, outline, detail, cover, focus, fontId)
    if (!layers.length) throw Error('No contours or fills detected. Board left unchanged.')
    return preview(name, commit(name, layers, old.revision, { budget: goal, pasteOnly: false }), 915, {
      contours: lines,
      fills: layers.length - lines,
    })
  },
)
define(
  'undo',
  {
    description: 'Swap the current and immediately preceding versions, including after replace.',
    inputSchema: { board, revision },
  },
  async ({ board: name, revision }) => {
    const old = current(name, revision)
    if (!old.revision) throw Error('No history')
    return preview(name, commit(name, [], old.revision, { undo: true }))
  },
)
define(
  'export',
  {
    description:
      'Save a layer-by-layer in-game placement guide (including JP font names and tags), full PNG, editable ProfileCardData v4 JSON and MessagePack in local/mcp/exports. Paste boards also export .steps.txt with one raw line per layer, bottom first. Returns file paths.',
    inputSchema: { board },
  },
  async ({ board: name }) => {
    const { layers, revision, budget, pasteOnly } = read(name),
      card = pack(layers),
      files: string[] = [],
      errors: string[] = []
    const outputs: Record<string, () => string | Buffer> = {
      json: () => JSON.stringify(card, null, 2),
      msgpack: () => Buffer.from(encode(card)),
      txt: () => placementGuide(layers),
      png: () => picture(layers, W).png,
    }
    if (pasteOnly && layers.length && layers.every(isPasteLayer))
      outputs['steps.txt'] = () => layers.map((l) => l.text).join('\n')
    for (const [ext, produce] of Object.entries(outputs)) {
      const path = resolve(exportsDir, name + '-r' + revision + '.' + ext)
      try {
        atomic(path, produce())
        files.push(path)
      } catch (e) {
        errors.push(String(e))
      }
    }
    return { result: { files, errors, revision, budget, pasteOnly, count: layers.length } }
  },
)
