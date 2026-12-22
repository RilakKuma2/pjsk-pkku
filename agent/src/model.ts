import catalog from './catalog.json' with { type: 'json' }
import { MAX, DEFAULT_BUDGET, W, H, MIN } from './limits'
export { MAX, DEFAULT_BUDGET, W, H, MIN }
// Preserve empty fields when exporting ProfileCardData v4.
const cardKeys = [
  'generals',
  'generalBackgrounds',
  'storyBackgrounds',
  'standMembers',
  'cardMembers',
  'honors',
  'bondsHonors',
  'texts',
  'collections',
  'others',
  'shapes',
  'stamps',
  'characterIcons',
  'materials',
  'userInterfaceIcons',
] as const
export const kinds = ['texts', 'shapes'] as const
export type Kind = (typeof kinds)[number]
export const labels: Record<Kind, string> = {
  texts: '텍스트',
  shapes: '도형',
}
export const shapes = [
  '',
  '원',
  '삼각형',
  '사각형',
  '둥근 사각형',
  '별',
  '하트',
  '육각형',
  '팔각형',
  '초승달',
  '물방울',
  '번개',
]
export const { colors, fonts } = catalog
export const color = (id = 1) => colors.find((c) => c.id === id)?.colorCode ?? '#444466'
export function resources(k: Kind) {
  return k === 'shapes' ? shapes.slice(1).map((name, i) => ({ id: i + 1, name })) : []
}
const lookup = new Map(kinds.map((k) => [k, new Map(resources(k).map((r) => [r.id, r]))]))
export function resource(k: Kind, id: number) {
  return lookup.get(k)?.get(id)
}
export type Vec = { x: number; y: number; z: number }
export type Transform = {
  position: Vec
  scale: Vec
  rotation: Vec & { w: number }
  layer: number
  lock: boolean
  visible: boolean
}
export type Fields = {
  id?: number
  type?: number
  text?: string
  size?: number
  fontId?: number
  colorId?: number
  outlineColorId?: number
  outlineSize?: number
  lineSpacing?: number
  alpha?: number
  outlineAlpha?: number
}
export type Layer = Fields & { kind: Kind; objectData: Transform }
export type Card = { version: number } & Record<
  (typeof cardKeys)[number],
  (Fields & { objectData: Transform })[]
>
export const angle = (o: Transform) => (-Math.atan2(o.rotation.z, o.rotation.w) * 360) / Math.PI
export function rotation(deg: number) {
  const a = (-deg * Math.PI) / 360
  return { x: 0, y: 0, z: Math.sin(a), w: Math.cos(a) }
}
export const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(n, min))
export const shapeHeight = [0, 1024, 900, 1024, 1024, 982, 940, 1024, 1024, 1024, 1024, 1024]
// ShapeContentView removes 16 logical pixels of padding at zero outline.
export const shapeInset = (outline = 0) => 16 * (1 - clamp(outline, 0, 1))
export const defaultShapeScale = (id: number) => H / ((shapeHeight[id] ?? 1024) - shapeInset())
export function dimensions(l: Layer): number[] {
  return l.kind === 'shapes' ? [1024, shapeHeight[l.id!] ?? 1024] : [400, 400]
}
export function title(l: Layer) {
  return l.kind === 'texts' ? l.text || '텍스트' : shapes[l.id!] || '도형'
}
export function create(
  kind: Kind,
  id = 1,
  x = W / 2,
  y = H / 2,
  s = kind === 'shapes' ? defaultShapeScale(id) : 1,
  deg = 0,
): Layer {
  const objectData = {
    position: { x: x - W / 2, y: H / 2 - y, z: 0 },
    scale: { x: s, y: s, z: 1 },
    rotation: rotation(deg),
    layer: 0,
    lock: false,
    visible: true,
  }
  let props: Fields = { id }
  switch (kind) {
    case 'texts':
      props = {
        text: 'よろしく！',
        fontId: 1,
        type: 513,
        size: 24,
        colorId: 1,
        outlineColorId: 2,
        outlineSize: 0,
        lineSpacing: 0,
      }
      break
    case 'shapes':
      props = { id, colorId: 23, alpha: 1, outlineColorId: 23, outlineAlpha: 1, outlineSize: 0 }
      break
  }
  return { kind, ...props, objectData }
}
export function shape(
  id: number,
  x: number,
  y: number,
  w: number,
  h: number,
  colorId: number,
  alpha = 1,
  deg = 0,
) {
  const l = create('shapes', id, x, y, w / 1024, deg)
  l.objectData.scale.y = h / shapeHeight[id]
  return { ...l, colorId, alpha }
}
export function pack(layers: Layer[]): Card {
  if (layers.length > MAX) throw Error(MAX + '개를 초과했습니다.')
  const c = Object.fromEntries(cardKeys.map((k) => [k, []])) as unknown as Card
  c.version = 4
  layers.forEach(({ kind, objectData, ...fields }, layer) =>
    c[kind].push({ ...fields, objectData: { ...objectData, layer } }),
  )
  return c
}
export function unpack(input: unknown): Layer[] {
  if (!input || typeof input !== 'object') throw Error('프로필 카드 파일이 아닙니다.')
  const c = ('customProfileCard' in input ? input.customProfileCard : input) as Card
  if (!c || ![1, 2, 3, 4].includes(c.version) || !kinds.some((k) => Array.isArray(c[k])))
    throw Error('ProfileCardData v1~4가 필요합니다.')
  for (const key of cardKeys) {
    if (key !== 'texts' && key !== 'shapes' && c[key]?.length)
      throw Error('지원하지 않는 게임 소재가 들어 있습니다 · ' + key)
  }
  const layers: Layer[] = []
  for (const kind of kinds)
    for (const row of c[kind] ?? []) {
      const o = row.objectData
      if (
        !o ||
        ![o.position?.x, o.position?.y, o.scale?.x, o.scale?.y, o.rotation?.z, o.rotation?.w, o.layer].every(
          Number.isFinite,
        ) ||
        !o.scale.x ||
        !o.scale.y
      )
        throw Error(labels[kind] + '의 좌표를 확인하세요.')
      if (
        [o.lock, o.visible].some((v) => v != null && typeof v !== 'boolean') ||
        [o.position.x, o.position.y, o.scale.x, o.scale.y].some((v) => Math.abs(v) > 100000)
      )
        throw Error('잘못된 레이어 속성')
      const base = create(kind, row.id ?? row.type)
      for (const key of Object.keys(base).filter(
        (k) => k !== 'objectData' && k !== 'kind',
      ) as (keyof Fields)[]) {
        if (!(key in row)) continue
        const v = row[key]
        if (
          base[key] != null &&
          (typeof v !== typeof base[key] || (typeof v === 'number' && !Number.isFinite(v)))
        )
          throw Error('잘못된 속성 ' + key)
      }
      if (kind === 'texts' && (typeof row.text !== 'string' || row.text.length > 10000))
        throw Error('텍스트를 확인하세요.')
      if (kind === 'shapes' && !resource(kind, row.id!)) throw Error('소재 ID를 확인하세요.')
      const fields: Fields = {}
      for (const key of Object.keys(base) as (keyof Layer)[]) {
        if (key === 'kind' || key === 'objectData') continue
        if (key in row) Object.assign(fields, { [key]: row[key] })
      }
      layers.push({ ...base, ...fields, kind, objectData: { ...base.objectData, ...o } })
      if (layers.length > MAX) throw Error(MAX + '개를 초과했습니다.')
    }
  return layers.sort((a, b) => a.objectData.layer - b.objectData.layer)
}
