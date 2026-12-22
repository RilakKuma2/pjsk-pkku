import { resolveGlyph } from '../fontData'
import { surface } from '../canvas'
import { layout, pastePosition, textPadding } from '../text'
import { angle, create, W, H, type Layer } from '../model'

// One visible character on a fresh JP 文字 layer. The only transferable
// state is the string, so neither the editor nor the MCP may move the layer.
export function pasteProblem(text: unknown) {
  if (typeof text !== 'string' || !text.length || text.length > 60 || /[\r\n]/.test(text))
    return '태그를 포함한 한 줄은 UTF-16 1~60단위여야 합니다.'
  const tags = text.match(/<[^<>]+>/g) ?? []
  const visible = text.replace(/<[^<>]+>/g, '')
  if (!/^[^<>\s\p{C}]$/u.test(visible) || !text.endsWith(visible))
    return '태그 뒤에 보이는 글자 하나를 넣으세요.'
  let fx = false
  for (const tag of tags) {
    if (
      /^<(?:#(?:[a-f\d]{3,4}|[a-f\d]{6}|[a-f\d]{8})|(?:mark|color)=#(?:[a-f\d]{3,4}|[a-f\d]{6}|[a-f\d]{8})|alpha=#[a-f\d]{2}|i|b)>$/i.test(
        tag,
      )
    )
      continue
    const m = tag.match(/^<(pos|voffset|size|scale|rotate|i angle)=(-?(?:\d+\.?\d*|\.\d+))>$/i)
    if (!m) return '지원하지 않는 붙여넣기 태그 ' + tag
    const key = m[1].toLowerCase(),
      n = Number(m[2])
    if (
      Math.abs(n) > 32766 ||
      (key === 'size' && (n <= 0 || n > 2048)) ||
      (key === 'scale' && (n === 0 || Math.abs(n) > 100)) ||
      (key === 'i angle' && Math.abs(n) > 180)
    )
      return '태그 값 범위 확인 ' + tag
    if (key === 'scale' || key === 'rotate') {
      if (fx) return 'scale과 rotate는 한 줄에서 하나만 사용하세요.'
      fx = true
    }
  }
}

export function pasteLayer(text: unknown, number = 1): Layer {
  const issue = pasteProblem(text)
  if (issue) throw Error(number + '번 ' + issue)
  return { ...create('texts'), outlineColorId: 1, text: text as string }
}

export function isPasteLayer(l: Layer) {
  const o = l.objectData
  return (
    l.kind === 'texts' &&
    l.fontId === 1 &&
    l.type === 513 &&
    l.size === 24 &&
    l.colorId === 1 &&
    l.outlineColorId === 1 &&
    l.outlineSize === 0 &&
    l.lineSpacing === 0 &&
    o.position.x === 0 &&
    o.position.y === 0 &&
    o.scale.x === 1 &&
    o.scale.y === 1 &&
    angle(o) === 0 &&
    o.visible &&
    !o.lock &&
    !pasteProblem(l.text)
  )
}

// For a hand-chosen rotated or mirrored glyph, centre the TMP quad with
// the same layout math as the renderer. No extra layer transform survives.
export function pasteAt(text: string, x: number, y: number) {
  const source = pasteLayer(text)
  if (/<(?:pos|voffset)=/i.test(text)) throw Error('이미 위치 태그가 있으면 x, y를 생략하세요.')
  const { placements, missing } = layout(surface(1, 1).getContext('2d')!, source)
  if (missing || placements.length !== 1) throw Error('1번 폰트에서 글자 또는 태그를 확인하세요. ' + missing)
  const p = placements[0]
  return pasteLayer(pastePosition(x - W / 2 - p.x - textPadding, H / 2 - y + p.y) + text)
}

export function positionedText(l: Layer) {
  const { position, scale } = l.objectData
  if (
    l.kind !== 'texts' ||
    l.fontId !== 1 ||
    l.type !== 514 ||
    l.outlineSize ||
    l.outlineColorId !== 1 ||
    angle(l.objectData) !== 0 ||
    scale.x !== 1 ||
    scale.y !== 1 ||
    !l.objectData.visible
  )
    return
  // Only absolute-size single glyphs are independent of the base font size.
  const m = l.text?.match(
    /^(<#[a-f\d]{6}(?:[a-f\d]{2})?>)?((?:<b>)?(?:<i(?: angle=-?\d+)?>)?)<size=(\d+(?:\.\d+)?)>(?:<scale=(\d+(?:\.\d+)?)>)?([^<>\s])$/iu,
  )
  if (!m || (!m[1] && l.colorId !== 1)) return
  const size = Number(m[3]),
    stretch = Number(m[4] ?? 1)
  // The left edge uses unscaled preferred width, while centre alignment
  // uses the scaled advance. The built-in example can run without fonts.
  const advance = resolveGlyph(1, m[5])?.width ?? ('●◆ノ'.includes(m[5]) ? 1 : undefined)
  if (advance === undefined || !size || size > 2048 || !stretch || stretch > 100) return
  const prefix = pastePosition(position.x + size * advance * (1 - stretch), position.y)
  const source = prefix + l.text
  if (source.length <= 60) return source
  // Keep the original tags when they fit. Otherwise round only the size
  // and stretch, with a conservative bound on the change in em dimensions.
  let best: string | undefined
  let error = 0.5
  for (let i = 0; i <= 4; i++)
    for (let j = 0; j <= 4; j++) {
      const h = +size.toFixed(i),
        s = +stretch.toFixed(j)
      const delta = 2 * Math.max(Math.abs(h - size), Math.abs(h * s - size * stretch))
      if (!h || !s || delta >= error) continue
      const text =
        prefix +
        (m[1] ?? '') +
        (m[2] ?? '') +
        '<size=' +
        h +
        '>' +
        (s === 1 ? '' : '<scale=' + s + '>') +
        m[5]
      if (text.length > 60) continue
      error = delta
      best = text
    }
  return best
}
