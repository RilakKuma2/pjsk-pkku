import { decodeAtlas, type Atlas } from './measured'
type Metrics = {
  units: number
  runs: [number, number, number][]
  point: number
  scale: number
  line: number
  ascent: number
  descent: number
  bold: number
  italic: number
  sub: number
  sup: number
  tab: number
  tabSize: number
}
export const loadedFonts = new Set<number>()
const signatures = new Map<number, string>()
export const fontKey = (id: number) => signatures.get(id) ?? ''
const data = new Map<number, Metrics>()
export function face(id = 1) {
  return data.get(id)
}
export function requireFont(id = 1) {
  if (!loadedFonts.has(id)) throw Error('일본판 1번 실측 자료를 확인하세요.')
}
let atlas: ReturnType<typeof decodeAtlas> | undefined
export const measured = (id: number) => id === 1 && atlas !== undefined
export const measuredGlyph = (id: number, ch: string) => (id === 1 ? atlas?.get(ch) : undefined)
export const measuredCharacters = () => (atlas ? [...atlas.keys()].join('') : '')
let revision = 0
export type MeasuredMode = 'reference' | 'capture'
export let measuredMode: MeasuredMode | undefined
export function installMeasured(input: Atlas, mode: MeasuredMode = 'reference') {
  const glyphs = decodeAtlas(input)
  // Only use the JP 7.2.0 optical fit with the matching capture format.
  measuredMode = input.version === 'versionName=7.2.0' ? mode : 'capture'
  const runs: Metrics['runs'] = Array.from(
    glyphs.values(),
    (g): [number, number, number] => {
      const cp = g.ch.codePointAt(0)!
      const width = measuredMode === 'reference' && g.ch === 'U' ? 774 : Math.round(g.advance * 1000)
      return [cp, cp, width]
    },
  ).sort((a, b) => a[0] - b[0])
  // JP slot 1 style defaults. Only the sampled code points are available.
  data.set(1, {
    units: 1000,
    runs,
    point: 75,
    scale: 2,
    line: 150,
    ascent: 66,
    descent: -9,
    bold: 7,
    italic: 35,
    sub: 0.5,
    sup: 0.5,
    tab: 26,
    tabSize: 10,
  })
  atlas = glyphs
  signatures.set(1, 'measured-' + ++revision)
  loadedFonts.add(1)
}
function advance(id: number, cp: number) {
  const m = data.get(id)
  if (!m) return
  let i = 0,
    j = m.runs.length - 1
  while (i <= j) {
    const k = (i + j) >> 1,
      [a, b, w] = m.runs[k]
    if (cp < a) j = k - 1
    else if (cp > b) i = k + 1
    else return w / m.units
  }
}
export function resolveGlyph(id: number, ch: string) {
  const cp = ch.codePointAt(0)!
  const width = advance(id, cp)
  if (width !== undefined) return { id, width }
}
export function fontReport(id: number, text: string) {
  const missing = new Set<string>()
  let raw = false
  const visible = text
    .split(/(<[^<>\n]+>)/g)
    .filter((token) => {
      if (/^<\/noparse>$/i.test(token)) {
        raw = false
        return false
      }
      if (raw) return true
      if (/^<noparse>$/i.test(token)) raw = true
      return token[0] !== '<' || !token.endsWith('>')
    })
    .join('')
  for (const ch of visible) {
    if (/[\r\n\t]/.test(ch)) continue
    const g = resolveGlyph(id, ch)
    if (!g) missing.add(ch)
  }
  return {
    fontId: id,
    loaded: loadedFonts.has(id),
    measured: measured(id),
    measuredMode: measured(id) ? measuredMode : undefined,
    missing: [...missing].join(''),
  }
}
export function fontNote(id: number, text: string) {
  const report = fontReport(id, text)
  if (!report.loaded) return id === 1 ? '1번 실측 자료 없음' : '1번 실측 문자만 지원합니다.'
  return [
    '실측 ' + measuredCharacters().length + '자 · ' + (measuredMode === 'reference' ? '보정 적용' : '캡처 기준'),
    report.missing && '글꼴에 없는 문자 ' + report.missing,
  ]
    .filter(Boolean)
    .join(' · ')
}
